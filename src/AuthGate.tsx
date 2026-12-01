import { useEffect, useState, lazy, Suspense, type FormEvent, type ChangeEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { ArrowRight, ArrowLeft, Users, Sparkles, ShieldCheck, Mail, LockKeyhole, Camera, Check, LoaderCircle, LogOut } from 'lucide-react';
import App from './App';
import MarkioLogo from './MarkioLogo';
const PublicSellerProfile = lazy(()=>import('./PublicSellerProfile'));
const PublicListingPage = lazy(()=>import('./PublicListingPage'));
const LegalPages = lazy(()=>import('./LegalPages'));
const LEGAL_VERSION='2026-11-30';

type Stage = 'loading' | 'welcome' | 'auth' | 'confirm' | 'onboarding' | 'app' | 'public-profile' | 'public-listing' | 'public-legal';
const age16Date = () => { const d = new Date(); d.setFullYear(d.getFullYear()-16); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); };

export default function AuthGate() {
  const [stage,setStage] = useState<Stage>('loading');
  const sharedParams = new URLSearchParams(window.location.search);
  const sharedProfileId = sharedParams.get('profile');
  const sharedListingId = sharedParams.get('listing');
  const [session,setSession] = useState<Session|null>(null);
  const [authMode,setAuthMode] = useState<'signup'|'login'>('signup');
  const [email,setEmail] = useState('');
  const [password,setPassword] = useState('');
  const [displayName,setDisplayName] = useState('');
  const [dob,setDob] = useState('');
  const [bio,setBio] = useState('');
  const [photo,setPhoto] = useState<File|null>(null);
  const [photoPreview,setPhotoPreview] = useState('');
  const [acceptedPolicies,setAcceptedPolicies] = useState(false);
  const [legalSlug,setLegalSlug] = useState<string|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [clientMissing,setClientMissing] = useState(!supabase);

  useEffect(() => {
    if (!supabase) { setStage('welcome'); return; }
    const client = supabase;
    let alive = true;
    let revision = 0;
    const pendingTimers = new Set<number>();
    const syncSession = async (next:Session|null) => {
      const currentRevision = ++revision;
      if (!alive) return;
      setSession(next);
      if (!next) {
        if (sharedParams.get('signin')!=='1' && sharedListingId && /^[0-9a-f-]{36}$/i.test(sharedListingId)) setStage('public-listing');
        else if (sharedProfileId && /^[0-9a-f-]{36}$/i.test(sharedProfileId)) setStage('public-profile');
        else setStage('welcome');
        return;
      }
      const {data,error:profileError} = await client.from('profiles').select('status,display_name').eq('id',next.user.id).maybeSingle();
      if (!alive || currentRevision !== revision) return;
      if (profileError) {
        setError('We could not verify your MARKIO profile right now. Your sign-in session is still active. Please retry shortly.');
        setStage(current => current === 'app' ? 'app' : 'onboarding');
      } else if (data?.status === 'active') {
        setError('');
        setDisplayName(data.display_name || next.user.user_metadata?.display_name || '');
        setStage('app');
      } else {
        setError('');
        setDisplayName(next.user.user_metadata?.display_name || '');
        setStage('onboarding');
      }
    };

    // Supabase emits INITIAL_SESSION after subscription. Keep its callback synchronous:
    // follow-up profile requests run on the next task, outside the auth lock.
    const {data:{subscription}} = client.auth.onAuthStateChange((event,next) => {
      if (event === 'TOKEN_REFRESHED') { setSession(next); return; }
      const timer = window.setTimeout(() => {
        pendingTimers.delete(timer);
        void syncSession(next);
      }, 0);
      pendingTimers.add(timer);
    });
    return () => {
      alive = false;
      revision += 1;
      pendingTimers.forEach(timer => window.clearTimeout(timer));
      pendingTimers.clear();
      subscription.unsubscribe();
    };
  }, []);

  const updatePhoto = (event:ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] || null;
    setError('');
    if (!file) { setPhoto(null); setPhotoPreview(''); return; }
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) { setError('Choose a JPG, PNG or WebP image.'); event.target.value=''; return; }
    if (file.size > 5*1024*1024) { setError('Your profile photo must be 5 MB or smaller.'); event.target.value=''; return; }
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
  };

  const submitAuth = async (event:FormEvent) => {
    event.preventDefault(); setError(''); setNotice('');
    if (!supabase) { setError('Backend setup is not finished yet. MARKIO needs the connected Supabase project and environment values.'); return; }
    if (password.length < 6) { setError('Use a password with at least 6 characters.'); return; }
    if (authMode==='signup') {
      if (!displayName.trim() || !dob) { setError('Enter your name and date of birth to continue.'); return; }
      if (!acceptedPolicies) { setError('Please agree to the Terms of Service and Privacy Policy before creating your account.'); return; }
      if (dob > age16Date()) { setError('MARKIO is for students aged 16 and above.'); return; }
    }
    setBusy(true);
    try {
      if (authMode==='signup') {
        const {data,error:signUpError} = await supabase.auth.signUp({
          email:email.trim().toLowerCase(), password,
          options:{data:{display_name:displayName.trim(),date_of_birth:dob,markio_terms_accepted:true,markio_terms_version:LEGAL_VERSION,markio_privacy_version:LEGAL_VERSION}}
        });
        if (signUpError) throw signUpError;
        if (!data.session) {
          setNotice('Email confirmation is enabled in the Supabase project. Turn off Confirm email in Supabase Authentication settings to let new members enter without a verification link.');
          setStage('confirm');
        } else {
          setSession(data.session); setStage('onboarding');
        }
      } else {
        const {data,error:signInError} = await supabase.auth.signInWithPassword({email:email.trim().toLowerCase(),password});
        if (signInError) throw signInError;
        setSession(data.session);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'We could not complete that request. Try again.');
    } finally { setBusy(false); }
  };

  const finishProfile = async (event:FormEvent) => {
    event.preventDefault(); setError(''); setNotice('');
    if (!supabase || !session) { setError('Your session has expired. Please sign in again.'); return; }
    if (!displayName.trim() || displayName.trim().length<2) { setError('Your display name must be at least 2 characters.'); return; }
    setBusy(true);
    try {
      const path = photo ? session.user.id+'/'+crypto.randomUUID()+'.'+(photo.type==='image/png'?'png':photo.type==='image/webp'?'webp':'jpg') : null;
      if(photo&&path){
        const {error:uploadError} = await supabase.storage.from('bloom-profile-photos').upload(path,photo,{contentType:photo.type,upsert:false});
        if(uploadError)throw uploadError;
      }
      const {error:profileError} = await supabase.rpc('complete_profile',{
        display_name_value:displayName.trim(),
        bio_value:bio.trim(),
        photo_path_value:path,
        interests_value:[],
        sports_value:[],
        likes_value:[],
        dislikes_value:[],
        intention_value:'meaningful_relationship'
      });
      if (profileError) {
        if(path)await supabase.storage.from('bloom-profile-photos').remove([path]);
        throw profileError;
      }
      setStage('app');
      setNotice('');
    } catch(e) {
      setError(e instanceof Error ? e.message : 'We could not save your profile. Please try again.');
    } finally { setBusy(false); }
  };

  const signOut = async () => {
    if (!supabase) return;
    setBusy(true);
    await supabase.auth.signOut();
    setSession(null); setStage('welcome'); setAuthMode('login'); setPassword(''); setBusy(false);
  };

  useEffect(() => {
    const shell=document.querySelector('.bloom-auth-shell') as HTMLElement|null;
    if(!shell||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const move=(event:PointerEvent)=>{const rect=shell.getBoundingClientRect();shell.style.setProperty('--pointer-x',String((event.clientX-rect.left)/rect.width));shell.style.setProperty('--pointer-y',String((event.clientY-rect.top)/rect.height));};
    shell.addEventListener('pointermove',move);
    return()=>shell.removeEventListener('pointermove',move);
  },[stage]);

  // Native browser motion: staged reveals, no animation package required.
  useEffect(() => {
    const shell = document.querySelector('.bloom-auth-shell') as HTMLElement | null;
    if (!shell) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const targets = shell.querySelectorAll<HTMLElement>('.bloom-auth-header, .bloom-auth-main > section, .bloom-auth-footer, .bloom-welcome > *, .bloom-form-panel > *, .bloom-form > *');
    if (reducedMotion.matches) {
      targets.forEach((target) => target.classList.add('auth-revealed'));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        (entry.target as HTMLElement).classList.add('auth-revealed');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -24px 0px' });
    targets.forEach((target, index) => {
      target.classList.add('auth-reveal');
      target.style.setProperty('--auth-delay', `${Math.min(index * 55, 440)}ms`);
      observer.observe(target);
    });
    return () => observer.disconnect();
  }, [stage]);

  if (stage==='public-listing' && sharedListingId) return <Suspense fallback={<div className="bloom-loading">Loading MARKIO listing…</div>}><PublicListingPage listingId={sharedListingId} onBack={()=>{window.history.replaceState({},'','/');setStage('welcome')}}/></Suspense>;
  if (stage==='public-profile' && sharedProfileId) return <Suspense fallback={<div className="bloom-loading">Loading MARKIO profile…</div>}><PublicSellerProfile userId={sharedProfileId} onBack={()=>{window.history.replaceState({},'','/');setStage('welcome')}}/></Suspense>;
  if (stage==='loading') return <div className="bloom-loading"><MarkioLogo className="auth-loading-logo"/><LoaderCircle className="bloom-spinner"/></div>;
  if (stage==='app' && session) return <App displayName={displayName} onSignOut={signOut} onProfileUpdate={setDisplayName}/>;

  return <div className="bloom-auth-shell">
    <div className="bloom-auth-glow bloom-glow-one"/><div className="bloom-auth-glow bloom-glow-two"/>
    <header className="bloom-auth-header">
      <button className="bloom-wordmark" onClick={()=>{setStage('welcome');setError('')}} aria-label="MARKIO home"><MarkioLogo className="auth-welcome-wordmark"/></button>
      <span className="bloom-campus"><span/> BELLS UNIVERSITY</span>
    </header>
    <main className="bloom-auth-main">
      {stage==='welcome' && <section className="bloom-welcome">
        <div className="bloom-orbit-art" aria-hidden="true"><div className="bloom-orbit orbit-a"/><div className="bloom-orbit orbit-b"/><div className="bloom-heart"><Users strokeWidth={1.5}/></div><span className="bloom-spark spark-a">✦</span><span className="bloom-spark spark-b">✧</span><span className="bloom-spark spark-c">✦</span><span className="bloom-art-caption">STUDENT-OWNED. CAMPUS-BASED.</span></div>
        <p className="bloom-eyebrow"><Sparkles size={14}/> BELLS UNIVERSITY MARKETPLACE</p>
        <h1>Find what you need.<br/><em>Support student businesses.</em></h1>
        <p className="bloom-welcome-copy">Discover products and services offered by students in your university community.</p>
        <div className="bloom-trust-row"><span><ShieldCheck size={16}/> Students aged 16+</span><span><LockKeyhole size={15}/> Privacy-minded</span></div>
        <button className="bloom-cta" onClick={()=>{setAuthMode('signup');setStage('auth');setError('')}}>Join MARKIO <ArrowRight size={18}/></button>
        <button className="bloom-text-btn" onClick={()=>{setAuthMode('login');setStage('auth');setError('')}}>Already have an account? <strong>Log in</strong></button>
        <p className="bloom-fineprint">A student marketplace made for the Bells University community.</p>
      </section>}
      {stage==='auth' && <section className="bloom-form-panel">
        <button className="bloom-back-link" onClick={()=>{setStage('welcome');setError('')}}><ArrowLeft size={16}/> Back</button>
        <p className="bloom-eyebrow"><Sparkles size={14}/> {authMode==='signup'?'YOUR MARKETPLACE ACCOUNT':'WELCOME BACK'}</p>
        <h1>{authMode==='signup'?'Create your MARKIO account.':'Good to see you again.'}</h1>
        <p className="bloom-form-intro">{authMode==='signup'?'Create an account to discover products and shop from student businesses.':'Log in to pick up where you left off.'}</p>
        <div className="bloom-mode-switch"><button className={authMode==='signup'?'active':''} onClick={()=>{setAuthMode('signup');setError('')}}>Create account</button><button className={authMode==='login'?'active':''} onClick={()=>{setAuthMode('login');setError('')}}>Log in</button></div>
        <form onSubmit={submitAuth} className="bloom-form">
          {authMode==='signup'&&<><label>Your name<input required autoComplete="name" value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="What should we call you?" maxLength={50}/></label><label>Date of birth <small>For Bells University students aged 16+</small><input required type="date" max={age16Date()} value={dob} onChange={e=>setDob(e.target.value)}/></label></>}
          <label>Email address<div className="bloom-input-wrap"><Mail size={17}/><input required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></div></label>
          <label>Password<div className="bloom-input-wrap"><LockKeyhole size={17}/><input required type="password" autoComplete={authMode==='signup'?'new-password':'current-password'} minLength={6} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 6 characters"/></div></label>
          {authMode==='signup'&&<label className="bloom-terms"><input className="bloom-terms-checkbox" type="checkbox" checked={acceptedPolicies} onChange={e=>setAcceptedPolicies(e.target.checked)}/><span className="bloom-terms-copy">I agree to MARKIO's <button type="button" onClick={()=>{setLegalSlug('terms-of-service');setStage('public-legal')}}>Terms of Service</button> and <button type="button" onClick={()=>{setLegalSlug('privacy-policy');setStage('public-legal')}}>Privacy Policy</button>.</span></label>}
          {error&&<p className="bloom-error" role="alert">{error}</p>}
          {clientMissing&&<p className="bloom-setup-note">Backend connection is pending. The form will work after the dedicated Supabase project and environment values are configured.</p>}
          <button className="bloom-cta" disabled={busy||clientMissing}>{busy?<LoaderCircle className="bloom-spinner"/>:authMode==='signup'?'Create my account':'Log in'} {!busy&&<ArrowRight size={17}/>}</button>
        </form>
        <p className="bloom-legal">By continuing, you agree to treat other members respectfully and use MARKIO responsibly.</p>
      </section>}
      {stage==='public-legal'&&<Suspense fallback={<section className="bloom-form-panel">Loading policy…</section>}><LegalPages slug={legalSlug} onBack={()=>setStage('auth')} onSelect={setLegalSlug} onIndex={()=>setLegalSlug(null)}/></Suspense>}
      {stage==='confirm'&&<section className="bloom-form-panel bloom-confirm-panel"><div className="bloom-confirm-icon"><Mail size={26}/></div><p className="bloom-eyebrow">ONE QUICK CHECK</p><h1>Check your inbox.</h1><p className="bloom-form-intro">{notice||'Use the verification link we emailed you, then log in to finish your profile.'}</p><button className="bloom-cta" onClick={()=>{setStage('auth');setAuthMode('login');setPassword('');setError('')}}>Back to log in <ArrowRight size={17}/></button><button className="bloom-text-btn" onClick={()=>{setStage('welcome');setNotice('')}}>Return home</button></section>}
      {stage==='onboarding'&&<section className="bloom-form-panel bloom-onboarding-panel">
        <div className="bloom-progress"><span/><span/><span/></div><p className="bloom-eyebrow"><Sparkles size={14}/> SET UP YOUR MARKETPLACE PROFILE</p><h1>Let’s make it <em>you.</em></h1><p className="bloom-form-intro">Set up your buyer profile so your campus marketplace account is ready.</p>
        <form className="bloom-form" onSubmit={finishProfile}>
          <label className="bloom-photo-upload"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={updatePhoto}/>{photoPreview?<img src={photoPreview} alt="Profile preview"/>:<span className="bloom-photo-placeholder"><Camera size={25}/><strong>Add a profile photo (optional)</strong><small>You can upload one later in Account Information · JPG, PNG or WebP · up to 5 MB</small></span>}<span className="bloom-photo-edit"><Camera size={15}/></span></label>
          <label>Display name<input required value={displayName} onChange={e=>setDisplayName(e.target.value)} maxLength={50} placeholder="Your name"/></label>
          <label>About you<textarea value={bio} onChange={e=>setBio(e.target.value)} maxLength={500} placeholder="What would you want someone to know about you?"/></label>
          <p className="bloom-legal">Your date of birth stays private. You can add your business details later if you become a seller.</p>
          {error&&<p className="bloom-error" role="alert">{error}</p>}
          <button className="bloom-cta" disabled={busy}>{busy?<><LoaderCircle className="bloom-spinner"/> Saving your profile…</>:<>Finish profile <Check size={17}/></>}</button>
        </form>
      </section>}
    </main>
    <footer className="bloom-auth-footer"><span>© {new Date().getFullYear()} MARKIO</span><span><ShieldCheck size={14}/> Built for student commerce</span></footer>
  </div>;
}
