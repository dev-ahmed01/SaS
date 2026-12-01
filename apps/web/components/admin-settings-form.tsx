"use client";
import { FormEvent, useEffect, useState } from "react";
import { TeamAccess } from "./team-access";
import { FieldOptions } from "./settings/field-options";

type Values = {
  currency_code:string; timezone:string; default_contribution_paise:number;
  sponsor_reminder_day:number; promoter_reminder_day:number;
  inactivity_months:number; automation_enabled:boolean;
};
type Editable = {
  monthly_amount_rupees:string; sponsor_day:string; promoter_day:string; inactivity_months:string;
};

function toForm(settings:Values): Editable {
  return {
    monthly_amount_rupees:(settings.default_contribution_paise/100).toString(),
    sponsor_day:settings.sponsor_reminder_day.toString(),
    promoter_day:settings.promoter_reminder_day.toString(),
    inactivity_months:settings.inactivity_months.toString()
  };
}

export function AdminSettingsForm(){
  const [current,setCurrent]=useState<Values|null>(null);
  const [form,setForm]=useState<Editable|null>(null);
  const [csrf,setCsrf]=useState("");
  const [role,setRole]=useState("viewer");
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  useEffect(()=>{
    let mounted=true;
    Promise.all([
      fetch("/api/admin/session",{cache:"no-store"}),
      fetch("/api/admin/settings",{cache:"no-store"})
    ]).then(async ([session,config])=>{
      if(!session.ok||!config.ok)throw Error("Settings are unavailable.");
      const identity=await session.json();
      const settings:Values=await config.json();
      if(mounted){
        setCsrf(identity.csrf_token);setRole(identity.role??"viewer");
        setCurrent(settings);setForm(toForm(settings));
      }
    }).catch(()=>{if(mounted)setError("Unable to load settings. Check your connection and try again.");})
      .finally(()=>{if(mounted)setLoading(false);});
    return ()=>{mounted=false;};
  },[]);
  function update(name:keyof Editable,value:string){
    setForm(old=>old?{...old,[name]:value}:old);setError("");setMessage("");
  }
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!form||!current||!csrf||saving||role!=="owner")return;
    const rupees=Number(form.monthly_amount_rupees);
    const paise=Math.round(rupees*100);
    const sponsor_day=Number(form.sponsor_day),promoter_day=Number(form.promoter_day),months=2;
    if(!Number.isFinite(rupees)||!Number.isSafeInteger(paise)||(paise!==current.default_contribution_paise&&(paise<25000||paise%25000!==0))||
      Math.abs(rupees*100-paise)>0.001||![sponsor_day,promoter_day,months].every(Number.isInteger)||
      sponsor_day<1||sponsor_day>28||promoter_day<1||promoter_day>28||months!==2){
      setError("Use a positive monthly commitment in ₹250 increments, reminder days 1–28, and the fixed two-month inactivity rule.");
      return;
    }
    setSaving(true);setMessage("");setError("");
    try{
      const res=await fetch("/api/admin/settings",{
        method:"PATCH",headers:{"Content-Type":"application/json","X-CSRF-Token":csrf},credentials:"same-origin",
        body:JSON.stringify({
          ...(paise!==current.default_contribution_paise?{default_contribution_paise:paise}:{}),
          sponsor_reminder_day:sponsor_day,promoter_reminder_day:promoter_day,inactivity_months:2,
        })
      });
      if(!res.ok){setError(res.status===403?"Your session could not be verified. Sign in again.":"Settings could not be saved. Please check the values.");return;}
      const saved:Values=await res.json();
      setCurrent(saved);setForm(toForm(saved));setMessage("Settings saved. Changes were recorded in the audit history.");
    } catch {setError("Connection problem. Your settings have not been confirmed.");}
    finally{setSaving(false);}
  }
  return <><section className="content-panel" aria-label="Organization configuration">
    <h2>Organisation Settings</h2>
    {loading&&<p role="status">Loading settings…</p>}
    {!loading&&!form&&<p role="alert">{error||"Settings unavailable."}</p>}
    {form&&current&&<form onSubmit={submit}>
      {role!=="owner"&&<p className="crm-muted">Only admins can access organisation settings.</p>}
      <fieldset className="settings-fieldset" disabled={role!=="owner"}>
      <div className="form-grid">
        <label className="field"><span className="field-label">Default monthly contribution (₹)</span><input type="number" min={current.default_contribution_paise<25000?"0.01":"250"}
          step={current.default_contribution_paise%25000!==0?"any":"250"}
          required value={form.monthly_amount_rupees} onChange={e=>update("monthly_amount_rupees",e.target.value)}/></label>
        <label className="field"><span className="field-label">Sponsor reminder day of month</span><input type="number" min="1" max="28" step="1" required value={form.sponsor_day} onChange={e=>update("sponsor_day",e.target.value)}/></label>
        <label className="field"><span className="field-label">Promoter follow-up day of month</span><input type="number" min="1" max="28" step="1" required value={form.promoter_day} onChange={e=>update("promoter_day",e.target.value)}/></label>
        <label className="field"><span className="field-label">Inactive after (months)</span><input type="number" min="2" max="2" readOnly value="2"/></label>
      </div>
      <div className="readonly-settings"><div><strong>Accounting currency</strong><span>{current.currency_code}</span></div><div><strong>Accounting timezone</strong><span>{current.timezone}</span></div></div>
      {message&&<p role="status" className="form-success">{message}</p>}
      {error&&<p role="alert" className="form-error">{error}</p>}
      <div className="form-actions"><button className="btn btn-secondary" type="button" disabled={saving} onClick={()=>{setForm(toForm(current));setError("");setMessage("");}}>Reset</button><button className="btn btn-primary" type="submit" disabled={saving}>{saving?"Saving…":"Save Changes"}</button></div>
      </fieldset>
    </form>}
  </section>
  {!loading&&current&&<FieldOptions csrf={csrf} role={role}/>}
  {role==="owner"&&<TeamAccess csrf={csrf}/>}
  </>;
}
