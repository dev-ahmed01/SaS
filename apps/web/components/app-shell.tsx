"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./ui/icon";
import { IstClock } from "./communication/ist-clock";

const navigation: { name: string; href: string; icon: IconName }[] = [
  {name:"Dashboard",href:"/dashboard",icon:"grid"},
  {name:"Prospects",href:"/prospects",icon:"users"},
  {name:"Promoters",href:"/promoters",icon:"user-plus"},
  {name:"Collections",href:"/collections",icon:"receipt"},
  {name:"Payouts",href:"/payouts",icon:"wallet"},
  {name:"Communication",href:"/communication",icon:"message"},
  {name:"Settings",href:"/settings",icon:"settings"},
];

const roleModules: Record<string,string[]> = {
  owner:["dashboard","prospects","promoters","collections","payouts","communication","settings"],
  crm:["dashboard","prospects","promoters"],
  finance:["dashboard","prospects","collections","payouts"],
  messaging:["dashboard","prospects","communication"],
  viewer:["dashboard","prospects","promoters","collections","payouts","communication"],
};

const roleLabels: Record<string,string> = {owner:"Admin",crm:"CRM",finance:"Finance",messaging:"Messaging",viewer:"Viewer"};

const ShellMounted = createContext(false);

export function AppShell({children}:{children:React.ReactNode}) {
  // Preserve one sidebar, navigation state and IST clock across module changes.
  // Existing page-level wrappers stay compatible but never produce nested frames.
  const alreadyMounted=useContext(ShellMounted);
  return alreadyMounted?<>{children}</>:<AppShellFrame>{children}</AppShellFrame>;
}

function AppShellFrame({children}:{children:React.ReactNode}) {
  const pathname = usePathname();
  const [mobileOpen,setMobileOpen] = useState(false);
  const [role,setRole]=useState<string|null>(null);
  const [signOutError,setSignOutError] = useState("");
  const [signingOut,setSigningOut] = useState(false);
  const [profileOpen,setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const mobileDrawerRef = useRef<HTMLElement>(null);
  const closeDrawer = () => { setMobileOpen(false); setProfileOpen(false); };
  const visibleNavigation=navigation.filter(item=>
    (roleModules[role??""]??["dashboard"]).includes(item.href.slice(1))
  );
  useEffect(()=>{
    let mounted=true;
    fetch("/api/admin/session",{cache:"no-store"})
      .then(async r=>{if(!r.ok)throw Error();return r.json();})
      .then(value=>{if(mounted)setRole(String(value.role??"viewer"));})
      .catch(()=>{if(mounted)setRole("viewer");});
    return()=>{mounted=false;};
  },[]);
  useEffect(()=>{
    if(!profileOpen)return;
    const onPointerDown=(event:PointerEvent)=>{
      if(event.target instanceof Node && !profileRef.current?.contains(event.target)){
        setProfileOpen(false);
      }
    };
    const onKeyDown=(event:KeyboardEvent)=>{
      if(event.key==="Escape"){
        setProfileOpen(false);
        profileButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown",onPointerDown);
    document.addEventListener("keydown",onKeyDown);
    return ()=>{
      document.removeEventListener("pointerdown",onPointerDown);
      document.removeEventListener("keydown",onKeyDown);
    };
  },[profileOpen]);
  useEffect(()=>{
    if(!mobileOpen)return;
    const drawer=mobileDrawerRef.current;
    const menuClose=drawer?.querySelector<HTMLButtonElement>(".mobile-close");
    menuClose?.focus();
    const keyDown=(event:KeyboardEvent)=>{
      if(event.key==="Escape"){
        event.preventDefault();
        if(profileOpen){setProfileOpen(false);profileButtonRef.current?.focus();return;}
        setMobileOpen(false);mobileToggleRef.current?.focus();
      }
      if(event.key!=="Tab"||!drawer)return;
      const choices=Array.from(drawer.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])'
      )).filter(item=>getComputedStyle(item).display!=="none"&&
        getComputedStyle(item).visibility!=="hidden");
      if(!choices.length)return;
      const first=choices[0],last=choices[choices.length-1];
      if(event.shiftKey&&document.activeElement===first){
        event.preventDefault();last.focus();
      }else if(!event.shiftKey&&document.activeElement===last){
        event.preventDefault();first.focus();
      }
    };
    document.addEventListener("keydown",keyDown);
    return ()=>document.removeEventListener("keydown",keyDown);
  },[mobileOpen,profileOpen]);

  async function signOut(){
    if(signingOut)return;
    setSigningOut(true);setSignOutError("");
    try {
      const response=await fetch("/api/admin/session",{cache:"no-store"});
      if(!response.ok){window.location.assign("/login");return;}
      const identity=await response.json();
      const result=await fetch("/api/admin/logout",{
        method:"POST",headers:{"X-CSRF-Token":identity.csrf_token},credentials:"same-origin"
      });
      if(!result.ok)throw new Error("Sign out failed");
      window.location.assign("/login");
    }catch{setSignOutError("Could not sign out. Please try again.");}
    finally{setSigningOut(false);}
  }

  return <ShellMounted.Provider value={true}><div className="app-frame">
    <a href="#main-content" className="skip-link">Skip to content</a>
    {mobileOpen && <button className="drawer-scrim" aria-label="Close navigation" onClick={closeDrawer}/>}
    <aside ref={mobileDrawerRef} className={"site-sidebar"+(mobileOpen?" mobile-open":"")} aria-label="Main navigation">
      <div className="sidebar-head">
        <Link className="brand-link" href="/dashboard" onClick={closeDrawer} aria-label="Emlen Foundation home">
          <span className="brand-mark"><Icon name="moon" size={33}/></span>
          <span className="brand-copy"><strong>Emlen Foundation</strong><small>Sponsor a Salah</small></span>
        </Link>
        <button className="icon-button mobile-close" onClick={closeDrawer} aria-label="Close menu"><Icon name="close"/></button>
      </div>
      <nav className="sidebar-nav" aria-label="Modules">
        {visibleNavigation.map(link=>{
          const active=pathname===link.href || pathname.startsWith(link.href+"/");
          return <Link key={link.href} href={link.href} onClick={closeDrawer} title={link.name} aria-current={active?"page":undefined} className={"sidebar-link"+(active?" active":"")}>
            <Icon name={link.icon} size={18}/><span className="nav-label">{link.name}</span>
          </Link>;
        })}
      </nav>
      <div className="sidebar-art" aria-hidden="true"/>
      <div ref={profileRef} className={"admin-profile"+(profileOpen?" open":"")}>
        <button ref={profileButtonRef} type="button" className="sidebar-bottom"
          aria-label="Admin account" aria-expanded={profileOpen} aria-controls="admin-profile-actions"
          onClick={()=>setProfileOpen(open=>!open)}>
          <span className="avatar">A</span>
          <span className="account-copy"><strong>{roleLabels[role??""]??"Account"}</strong><small>Masjid Management</small></span>
          <Icon name="chevron-down" size={17} className="profile-chevron"/>
        </button>
        {profileOpen&&<div className="admin-profile-menu" id="admin-profile-actions" aria-label="Admin actions">
          <button className="sidebar-logout" type="button" onClick={signOut}
            disabled={signingOut} aria-label="Sign out">
            <Icon name="logout" size={17}/><span>{signingOut?"Signing out…":"Sign out"}</span>
          </button>
          {signOutError&&<p role="alert" className="logout-error">{signOutError}</p>}
        </div>}
      </div>
    </aside>
    <div className="app-content">
      <header className="topbar">
        <button ref={mobileToggleRef} className="icon-button mobile-toggle" aria-label="Open navigation" aria-expanded={mobileOpen} onClick={()=>setMobileOpen(true)}><Icon name="menu"/></button>
        <h1 className="topbar-name">{navigation.find(link=>pathname===link.href || pathname.startsWith(link.href+"/"))?.name ?? "Dashboard"}</h1>
        <IstClock/>
      </header>
      <main id="main-content" className="page-content">{children}</main>
    </div>
  </div></ShellMounted.Provider>;
}
