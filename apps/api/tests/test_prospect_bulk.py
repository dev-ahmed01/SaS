"""Bulk import acceptance tests: no side effects on preview or rejected batches."""
import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session
from test_prospects import login

from app.models import AuditEvent, PromoterAssignment, Prospect, SponsorshipRate

pytest_plugins = ("test_prospects",)


def payload(*, batch=None, rows=None, commit=False, **other):
    return {
        "batch_id": str(batch or uuid.uuid4()),
        "commit": commit,
        "rows": rows or [
            {"full_name": "Shared Name", "mobile_number": "+919876540001",
             "area_city": "Bengaluru"},
            {"full_name": "Shared Name", "mobile_number": "+919876540002",
             "monthly_contribution_paise": 75000},
        ],
        **other,
    }


def test_preview_does_not_write_and_commit_is_atomic_and_idempotent(system):
    client, engine = system
    source = payload()
    assert client.post("/v1/prospects/bulk", json=source).status_code == 401
    csrf = login(client)
    assert client.post("/v1/prospects/bulk", json=source).status_code == 403
    path = "/v1/prospects/bulk"
    preview = client.post(path, headers=csrf, json=source)
    assert preview.status_code == 200, preview.text
    data = preview.json()
    assert data["preview_only"] and data["ready"] == 2 and data["blocked"] == 0
    with Session(engine) as db:
        assert db.scalar(select(func.count()).select_from(Prospect)) == 0
        assert db.scalar(select(func.count()).select_from(SponsorshipRate)) == 0

    approved = {
        **source, "commit": True,
        "expected_month": data["default_start_month"],
        "expected_default_amount_paise": data["default_amount_paise"],
    }
    response = client.post(path, headers=csrf, json=approved)
    assert response.status_code == 200, response.text
    assert response.json()["added"] == 2
    assert all(x["status"] == "added" for x in response.json()["rows"])
    with Session(engine) as db:
        people = db.scalars(select(Prospect)).all()
        assert len(people) == 2
        assert len({p.mobile_number for p in people}) == 2
        assert all(p.full_name == "Shared Name" for p in people)
        assert all(p.crm_stage == "inactive" for p in people)
        assert all(p.lifecycle_status == "new" for p in people)
        assert all(p.whatsapp_opt_in is False for p in people)
        assert db.scalar(select(func.count()).select_from(SponsorshipRate)) == 2
        assert db.scalar(select(func.count(AuditEvent.id)).where(
            AuditEvent.action == "prospect.bulk_created",
        )) == 2
    repeated = client.post(path, headers=csrf, json=approved)
    assert repeated.status_code == 200, repeated.text
    assert repeated.json()["added"] == 0
    assert repeated.json()["already_imported"] == 2
    assert client.get("/v1/prospects").json()["total"] == 2


def test_shared_numbers_import_as_distinct_rows_and_existing_numbers_are_allowed(system):
    client, engine = system
    csrf = login(client)
    path = "/v1/prospects/bulk"
    source = payload(rows=[
        {"full_name": "Same Person", "mobile_number": "+919876540010",
         "monthly_contribution_paise": 25000},
        {"full_name": "Same Person", "mobile_number": "+919876540010",
         "monthly_contribution_paise": 75000},
    ])
    preview = client.post(path, headers=csrf, json=source).json()
    assert preview["ready"] == 2 and preview["blocked"] == 0
    with Session(engine) as db:
        assert db.scalar(select(func.count()).select_from(Prospect)) == 0
    approved = {
        **source, "commit": True,
        "expected_month": preview["default_start_month"],
        "expected_default_amount_paise": preview["default_amount_paise"],
    }
    saved = client.post(path, headers=csrf, json=approved)
    assert saved.status_code == 200, saved.text
    assert saved.json()["added"] == 2
    assert len({row["prospect_id"] for row in saved.json()["rows"]}) == 2
    replay = client.post(path, headers=csrf, json=approved)
    assert replay.status_code == 200, replay.text
    assert replay.json()["already_imported"] == 2
    assert replay.json()["added"] == 0

    later = payload(rows=[
        {"full_name": "Same Person", "mobile_number": "+919876540010",
         "monthly_contribution_paise": 50000},
    ])
    pre = client.post(path, headers=csrf, json=later).json()
    assert pre["ready"] == 1 and pre["blocked"] == 0
    result = client.post(path, headers=csrf, json={
        **later, "commit": True, "expected_month": pre["default_start_month"],
        "expected_default_amount_paise": pre["default_amount_paise"],
    })
    assert result.status_code == 200, result.text
    with Session(engine) as db:
        people = db.scalars(select(Prospect)).all()
        assert len(people) == 3
        assert {p.mobile_number for p in people} == {"+919876540010"}
        assert {p.monthly_contribution_paise for p in people} == {25000, 50000, 75000}
        assert db.scalar(select(func.count()).select_from(SponsorshipRate)) == 3


def test_import_rejects_unsafe_fields_invalid_sponsorship_and_stale_confirmation(system):
    client, engine = system
    csrf = login(client)
    path = "/v1/prospects/bulk"
    for row in [
        {"full_name": "Forged person", "mobile_number": "+919876540030",
         "crm_stage": "active"},
        {"full_name": "Broken amount", "mobile_number": "+919876540031",
         "monthly_contribution_paise": 12500},
        {"full_name": "Invalid phone", "mobile_number": "9876540032"},
    ]:
        assert client.post(path, headers=csrf, json=payload(rows=[row])).status_code == 422
    assert client.post(path, headers=csrf, json=payload(rows=[
        {"full_name": "Batch Candidate", "mobile_number": f"+91987654{i:04d}"}
        for i in range(101)
    ])).status_code == 422
    source = payload(rows=[
        {"full_name": "Boundary person", "mobile_number": "+919876540038"},
    ])
    preview = client.post(path, headers=csrf, json=source).json()
    stale = client.post(path, headers=csrf, json={
        **source, "commit": True, "expected_month": preview["default_start_month"],
        "expected_default_amount_paise": preview["default_amount_paise"] + 25000,
    })
    assert stale.status_code == 409
    with Session(engine) as db:
        assert db.scalar(select(func.count()).select_from(Prospect)) == 0


def test_import_request_id_cannot_be_reused_with_different_details(system):
    client, _ = system
    csrf = login(client)
    path = "/v1/prospects/bulk"
    source = payload(rows=[
        {"full_name": "Original owner", "mobile_number": "+919876540041"},
    ])
    pre = client.post(path, headers=csrf, json=source).json()
    good = client.post(path, headers=csrf, json={
        **source, "commit": True, "expected_month": pre["default_start_month"],
        "expected_default_amount_paise": pre["default_amount_paise"],
    })
    assert good.status_code == 200, good.text
    changed = payload(batch=uuid.UUID(source["batch_id"]), rows=[
        {"full_name": "Other identity", "mobile_number": "+919876540042"},
    ])
    assert client.post(path, headers=csrf, json=changed).json()["blocked"] == 1
    assert client.get("/v1/prospects").json()["total"] == 1

def test_split_fields_and_promoter_are_saved_atomically(system):
    client, engine = system
    csrf = login(client)
    promoter = client.post("/v1/promoters", headers=csrf, json={
        "full_name": "Test Promoter", "mobile_number": "+919876549999",
    })
    assert promoter.status_code == 201, promoter.text
    promoter_id = promoter.json()["id"]
    source = payload(rows=[{
        "full_name": "Sample Multi Word", "first_name": "Sample", "last_name": "Multi Word",
        "mobile_number": "+919876541234", "area_city": "Bengaluru",
        "email": "sample@example.com", "monthly_contribution_paise": 25000,
        "promoter": "test promoter",
    }])
    path = "/v1/prospects/bulk"
    preview = client.post(path, headers=csrf, json=source)
    assert preview.status_code == 200, preview.text
    pre = preview.json()
    assert pre["rows"][0]["promoter_id"] == promoter_id
    assert pre["ready"] == 1
    with Session(engine) as db:
        assert db.scalar(select(func.count()).select_from(Prospect)) == 0
        assert db.scalar(select(func.count()).select_from(PromoterAssignment)) == 0
    approved = {
        **source, "commit": True, "expected_month": pre["default_start_month"],
        "expected_default_amount_paise": pre["default_amount_paise"],
        "expected_promoter_ids": [promoter_id],
    }
    result = client.post(path, headers=csrf, json=approved)
    assert result.status_code == 200, result.text
    assert result.json()["added"] == 1
    with Session(engine) as db:
        person = db.scalars(select(Prospect)).one()
        assert person.first_name == "Sample" and person.last_name == "Multi Word"
        assert person.email == "sample@example.com"
        assert person.crm_stage == "inactive" and not person.whatsapp_opt_in
        assert person.monthly_contribution_paise == 25000
        assignment = db.scalars(select(PromoterAssignment)).one()
        assert str(assignment.promoter_id) == promoter_id
        assert assignment.prospect_id == person.id
    repeated = client.post(path, headers=csrf, json=approved)
    assert repeated.status_code == 200, repeated.text
    assert repeated.json()["already_imported"] == 1


def test_unknown_promoter_blocks_batch(system):
    client, engine = system
    csrf = login(client)
    path = "/v1/prospects/bulk"
    source = payload(rows=[{
        "full_name": "Sample Person", "first_name": "Sample", "last_name": "Person",
        "mobile_number": "+919876541235", "promoter": "Not registered",
    }])
    pre = client.post(path, headers=csrf, json=source).json()
    assert pre["blocked"] == 1
    response = client.post(path, headers=csrf, json={
        **source, "commit": True, "expected_month": pre["default_start_month"],
        "expected_default_amount_paise": pre["default_amount_paise"],
        "expected_promoter_ids": [None],
    })
    assert response.status_code == 409
    with Session(engine) as db:
        assert db.scalar(select(func.count()).select_from(Prospect)) == 0
