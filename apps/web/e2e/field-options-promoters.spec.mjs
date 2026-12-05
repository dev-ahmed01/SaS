import {test,expect} from "@playwright/test";

async function signIn(page){
  await page.goto("/login");
  await page.getByRole("textbox",{name:"Email address"}).fill("admin@foundation.org");
  await page.getByLabel("Password",{exact:true})
    .fill("integration-only-long-password-123");
  await page.getByRole("button",{name:"Sign In"}).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}
test.beforeEach(async({page})=>signIn(page));

test("Settings hides field management and approved payout choices remain available",async({page})=>{
  await page.goto("/settings");
  await expect(page.getByRole("heading",{name:"Organisation Settings"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Manage field options"})).toHaveCount(0);
  await page.goto("/payouts");
  const purpose=page.getByRole("combobox",{name:"Payout purpose"});
  await expect(purpose).toBeVisible();
  await expect(purpose.locator("option",{hasText:"Rent"})).toHaveCount(1);
  await purpose.selectOption({label:"Rent"});
  await expect(purpose).not.toHaveValue("");
});

test("Finance can view prospects but not modify them or access Settings",async({page})=>{
  const session=await (await page.request.get("/api/admin/session")).json();
  const headers={"X-CSRF-Token":session.csrf_token,Origin:new URL(page.url()).origin};
  const email="finance-"+crypto.randomUUID()+"@foundation.org";
  const password="synthetic-finance-password-123";
  const staff=await page.request.post("/api/admin/users",{headers,data:{email,password,role:"finance"}});
  expect(staff.status(),await staff.text()).toBe(201);
  const prospect=await page.request.post("/api/admin/prospects",{headers,data:{
    full_name:"Read Only Sponsor",mobile_number:"+919876540099",
  }});
  expect(prospect.status(),await prospect.text()).toBe(201);
  const id=(await prospect.json()).id;
  const logout=await page.request.post("/api/admin/logout",{headers});
  expect(logout.status()).toBe(200);
  await page.goto("/login");
  await page.getByRole("textbox",{name:"Email address"}).fill(email);
  await page.getByLabel("Password",{exact:true}).fill(password);
  await page.getByRole("button",{name:"Sign In"}).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/prospects");
  await expect(page.getByRole("heading",{name:"All Prospects"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Add Prospects",exact:true})).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Import prospects"})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Export all results"})).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Stages",exact:true})).toHaveCount(0);
  for(const path of ["add","bulk","stages"]){
    await page.goto("/prospects/"+path);
    await expect(page).toHaveURL(/\/prospects$/);
  }
  await page.goto("/prospects/"+id);
  await expect(page.getByRole("heading",{name:"Read Only Sponsor"})).toBeVisible();
  for(const name of ["Edit details","Mark Active","Log follow-up","Delete prospect"]){
    await expect(page.getByRole("button",{name,exact:true})).toHaveCount(0);
  }
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/dashboard$/);
  expect((await page.request.get("/api/admin/settings")).status()).toBe(403);
  expect((await page.request.get("/api/admin/settings/field-options")).status()).toBe(403);
  expect((await page.request.get("/api/admin/payouts/purpose-options")).status()).toBe(200);
});

test("Redesigned promoter profile remains editable and has aligned assignment cards",async({page,isMobile})=>{
  const number="9667"+String(Date.now()%1000000).padStart(6,"0");
  await page.goto("/promoters/add");
  await page.getByRole("textbox",{name:/First Name/}).fill("Redesign Demo");
  await page.getByRole("textbox",{name:/Mobile/}).fill(number);
  await page.getByRole("button",{name:"Add Promoter",exact:true}).click();
  await expect(page).toHaveURL(/\/promoters\/[0-9a-f-]{36}$/);
  const hero=page.locator(".promoter-hero");
  await expect(hero.getByRole("button",{name:"Edit details"})).toBeVisible();
  await expect(hero.getByRole("button",{name:"Mark Inactive"})).toBeVisible();
  await expect(page.locator(".promoter-metric")).toHaveCount(3);
  await expect(page.getByRole("region",{name:"Personal details"})).toBeVisible();
  const panels=page.locator(".promoter-assignments-grid .crm-assignment-card");
  await expect(panels).toHaveCount(2);
  await expect(page.getByRole("region",{name:"Internal promoter notes"})).toBeVisible();
  if(!isMobile){
    const boxes=await Promise.all([0,1].map(i=>panels.nth(i).boundingBox()));
    expect(Math.abs(boxes[0].y-boxes[1].y)).toBeLessThan(8);
    const facts=page.locator(".promoter-profile-fact");
    const positions=await Promise.all([0,1,2,3].map(i=>facts.nth(i).boundingBox()));
    expect(Math.max(...positions.map(x=>x.y))-Math.min(...positions.map(x=>x.y)))
      .toBeLessThan(8);
  }
  await hero.getByRole("button",{name:"Edit details"}).click();
  await expect(page.getByRole("button",{name:"Save Changes"})).toBeVisible();
});
