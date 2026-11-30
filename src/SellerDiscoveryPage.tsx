import { useEffect, useState } from 'react';
import { ArrowRight, Store, Users, RefreshCw } from 'lucide-react';
import { supabase } from './lib/supabase';

type Seller={user_id:string;store_name:string;description:string;whatsapp_phone:string;status:string;logo_path?:string|null;cover_path?:string|null;gallery_paths?:string[]};
type Profile={id:string;display_name:string;username:string;photo_path:string|null};
type Card={seller:Seller;profile:Profile;photoUrl:string};

const storeImage=(path:string|null|undefined)=>path&&supabase?supabase.storage.from('marketplace-images').getPublicUrl(path).data.publicUrl:'';

export default function SellerDiscoveryPage({onOpen,compact=false,onViewAll}:{onOpen:(seller:Seller)=>void;compact?:boolean;onViewAll?:()=>void}){
 const [cards,setCards]=useState<Card[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const load=async()=>{
  const client=supabase;
  if(!client){setError('MARKIO is not connected to its marketplace database.');setLoading(false);return}
  setLoading(true);setError('');
  try{
   const {data:stores,error:storeError}=await client.from('seller_profiles').select('user_id,store_name,description,whatsapp_phone,status,logo_path,cover_path,gallery_paths').eq('status','approved').order('created_at',{ascending:false});
   if(storeError)throw storeError;
   const rows=(stores||[]) as Seller[];
   if(!rows.length){setCards([]);return}
   const ids=rows.map(row=>row.user_id);
   const {data:profiles,error:profileError}=await client.from('profiles').select('id,display_name,username,photo_path').in('id',ids).eq('public_profile_enabled',true);
   if(profileError)throw profileError;
   const visible=(profiles||[]) as Profile[];
   const byId=new Map(visible.map(profile=>[profile.id,profile]));
   const next=await Promise.all(rows.filter(store=>byId.has(store.user_id)).map(async seller=>{
    const profile=byId.get(seller.user_id)!;
    let photoUrl='';
    if(profile.photo_path){
     const {data}=await client.storage.from('bloom-profile-photos').createSignedUrl(profile.photo_path,3600);
     photoUrl=data?.signedUrl||'';
    }
    return {seller,profile,photoUrl:photoUrl||storeImage(seller.logo_path)};
   }));
   const shuffled=next.slice();
   for(let index=shuffled.length-1;index>0;index--){const swap=Math.floor(Math.random()*(index+1));[shuffled[index],shuffled[swap]]=[shuffled[swap],shuffled[index]]}
   setCards(compact?shuffled.slice(0,4):shuffled);
  }catch(e){setError(e instanceof Error?e.message:'Seller profiles could not be loaded.')}
  finally{setLoading(false)}
 };
 useEffect(()=>{void load()},[]);
 return <section className={compact?"market-seller-discovery market-seller-discovery-compact":"market-seller-discovery"}>
  {compact?<div className="market-section-head"><div><span className="market-kicker">STUDENT COMMUNITY</span><h2>Student sellers to discover</h2></div><button className="market-link" onClick={onViewAll}>Explore all <ArrowRight size={15}/></button></div>:<div className="market-page-heading"><span className="market-kicker">BELLS UNIVERSITY BUSINESSES</span><h1>Discover student sellers</h1><p>Explore approved student businesses and support the people building them on campus.</p></div>}
  {loading?<div className="market-empty">Loading student sellers…</div>:error?<div className="market-empty" role="alert"><Store size={26}/><h3>Seller profiles could not load</h3><p>{error}</p><button className="market-secondary" onClick={()=>void load()}><RefreshCw size={15}/> Try again</button></div>:cards.length?<div className="market-seller-grid">{cards.map(({seller,profile,photoUrl})=><article className="market-seller-card" key={seller.user_id}><div className="market-seller-card-avatar">{photoUrl?<img src={photoUrl} alt={profile.display_name}/>:<span>{(profile.display_name||seller.store_name).slice(0,1).toUpperCase()}</span>}</div><div className="market-seller-card-copy"><h2>{profile.display_name||seller.store_name}</h2><small>@{profile.username}</small><strong>{seller.store_name}</strong><p>{seller.description||'Student-owned business at Bells University.'}</p></div><button className="market-primary" onClick={()=>onOpen(seller)}>View profile <ArrowRight size={15}/></button></article>)}</div>:<div className="market-empty"><Users size={28}/><h3>No public seller profiles yet</h3><p>Approved sellers who enable public profile sharing will appear here.</p></div>}
 </section>;
}
