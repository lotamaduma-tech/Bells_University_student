import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Heart, MessageCircle, Package, Search, Share2, ShoppingCart, ShieldCheck, Store, Flag, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { supabase } from './lib/supabase';

export type ProductDetailsListing = {
  id:string;
  seller_id:string;
  title:string;
  description:string;
  category:string;
  price_ngn:number;
  image_paths:string[];
  availability:string;
  fulfillment:string;
  created_at:string;
  status?:string;
  is_pinned?:boolean;
  store?:{
    user_id?:string;
    store_name:string;
    description:string;
    whatsapp_phone?:string;
    status?:string;
    logo_path?:string|null;
    cover_path?:string|null;
    gallery_paths?:string[];
  }|null;
};

type RelatedListing = ProductDetailsListing;

type SellerIdentity = {
  id:string;
  display_name:string;
  username:string;
  photo_path:string|null;
  public_profile_enabled:boolean;
};

type Props = {
  item:ProductDetailsListing;
  currentUserId:string;
  onBack:()=>void;
  onContact:(item:ProductDetailsListing)=>void;
  onShare:(item:ProductDetailsListing)=>void;
  onReport:(item:ProductDetailsListing)=>void;
  onAddToCart:(item:ProductDetailsListing)=>void;
  onOpenSeller:(seller:NonNullable<ProductDetailsListing['store']>)=>void;
  onOpenProduct:(item:RelatedListing)=>void;
  onSearch:(term:string)=>void;
  onViewCategory:(category:string)=>void;
};

const money=(value:number)=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0}).format(value);
const imageUrl=(path?:string|null)=>path&&supabase?supabase.storage.from('marketplace-images').getPublicUrl(path).data.publicUrl:'';
const initials=(name:string)=>name.trim().split(/\\s+/).slice(0,2).map(part=>part[0]||'').join('').toUpperCase()||'S';

export default function ProductDetailsPage({item,currentUserId,onBack,onContact,onShare,onReport,onAddToCart,onOpenSeller,onOpenProduct,onSearch,onViewCategory}:Props){
  const [activeImage,setActiveImage]=useState(0);
  const [sellerIdentity,setSellerIdentity]=useState<SellerIdentity|null>(null);
  const [sellerPhoto,setSellerPhoto]=useState('');
  const [saved,setSaved]=useState(false);
  const [saveBusy,setSaveBusy]=useState(false);
  const [saveMessage,setSaveMessage]=useState('');
  const [related,setRelated]=useState<RelatedListing[]>([]);
  const [relatedLoading,setRelatedLoading]=useState(true);
  const [relatedError,setRelatedError]=useState('');
  const [searchTerm,setSearchTerm]=useState('');
  const [searchError,setSearchError]=useState('');

  const images=useMemo(()=>item.image_paths?.filter(Boolean)||[],[item.image_paths]);
  const currentImage=images[Math.min(activeImage,Math.max(images.length-1,0))];

  useEffect(()=>{setActiveImage(0);setSaved(false);setSaveMessage('')},[item.id]);

  useEffect(()=>{
    let active=true;
    setSellerIdentity(null);setSellerPhoto('');
    if(!supabase){return()=>{active=false}}
    void (async()=>{
      const {data,error}=await supabase.from('profiles').select('id,display_name,username,photo_path,public_profile_enabled').eq('id',item.seller_id).maybeSingle();
      if(!active||error||!data)return;
      setSellerIdentity(data as SellerIdentity);
      if(data.photo_path){
        const {data:signed}=await supabase.storage.from('bloom-profile-photos').createSignedUrl(data.photo_path,3600);
        if(active&&signed?.signedUrl)setSellerPhoto(signed.signedUrl);
      }
    })();
    return()=>{active=false};
  },[item.seller_id]);

  useEffect(()=>{
    let active=true;
    setSaved(false);
    if(!supabase||!currentUserId)return()=>{active=false};
    void supabase.from('saved_listings').select('listing_id').eq('user_id',currentUserId).eq('listing_id',item.id).maybeSingle()
      .then(({data,error})=>{if(active&&!error)setSaved(Boolean(data))});
    return()=>{active=false};
  },[item.id,currentUserId]);

  useEffect(()=>{
    let active=true;
    setRelated([]);setRelatedError('');setRelatedLoading(true);
    if(!supabase){setRelatedLoading(false);return()=>{active=false}}
    const fields='id,seller_id,title,description,category,price_ngn,image_paths,availability,fulfillment,created_at,status,is_pinned';
    void (async()=>{
      try{
        const {data:categoryRows,error:categoryError}=await supabase.from('marketplace_listings').select(fields)
          .eq('status','approved').eq('category',item.category).neq('id',item.id).neq('availability','unavailable')
          .order('is_pinned',{ascending:false}).order('created_at',{ascending:false}).limit(8);
        if(categoryError)throw categoryError;
        let rows=(categoryRows||[]) as RelatedListing[];
        if(rows.length<4){
          const existing=new Set([item.id,...rows.map(row=>row.id)]);
          const {data:fallbackRows,error:fallbackError}=await supabase.from('marketplace_listings').select(fields)
            .eq('status','approved').neq('id',item.id).neq('availability','unavailable')
            .order('is_pinned',{ascending:false}).order('created_at',{ascending:false}).limit(16);
          if(fallbackError)throw fallbackError;
          rows=[...rows,...((fallbackRows||[]) as RelatedListing[]).filter(row=>!existing.has(row.id))].slice(0,8);
        }
        const sellerIds=[...new Set(rows.map(row=>row.seller_id))];
        if(sellerIds.length){
          const {data:stores,error:storeError}=await supabase.from('seller_profiles').select('user_id,store_name,description,whatsapp_phone,status,logo_path,cover_path,gallery_paths').in('user_id',sellerIds);
          if(storeError)throw storeError;
          rows=rows.map(row=>({...row,store:(stores||[]).find(store=>store.user_id===row.seller_id)||null}));
        }
        if(active)setRelated(rows);
      }catch(error){
        if(active)setRelatedError(error instanceof Error?error.message:'Recommendations could not be loaded.');
      }finally{if(active)setRelatedLoading(false)}
    })();
    return()=>{active=false};
  },[item.id,item.category]);

  const toggleSave=async()=>{
    if(!supabase||!currentUserId){setSaveMessage('Sign in to save this product.');return}
    if(saveBusy)return;
    setSaveBusy(true);setSaveMessage('');
    try{
      if(saved){
        const {error}=await supabase.from('saved_listings').delete().eq('user_id',currentUserId).eq('listing_id',item.id);
        if(error)throw error;
        setSaved(false);setSaveMessage('Removed from saved products.');
      }else{
        const {error}=await supabase.from('saved_listings').insert({user_id:currentUserId,listing_id:item.id});
        if(error)throw error;
        setSaved(true);setSaveMessage('Product saved.');
      }
    }catch(error){setSaveMessage(error instanceof Error?error.message:'Could not update saved products.')}
    finally{setSaveBusy(false)}
  };

  const submitSearch=(event:FormEvent)=>{
    event.preventDefault();
    const term=searchTerm.trim();
    if(term.length<2){setSearchError('Enter at least 2 characters to search.');return}
    setSearchError('');
    onSearch(term);
  };

  const moveImage=(direction:number)=>{
    if(images.length<2)return;
    setActiveImage(current=>(current+direction+images.length)%images.length);
  };

  const sellerName=sellerIdentity?.display_name||item.store?.store_name||'Student seller';

  return <div className="markio-product-details">
    <div className="markio-product-detail-breadcrumb"><button type="button" onClick={onBack}><ArrowLeft size={16}/> Back to Marketplace</button><span>Marketplace <i>/</i> {item.category}</span></div>
    <div className="markio-product-detail-layout">
      <section className="markio-product-gallery" aria-label="Product images">
        <div className="markio-product-main-image">
          {currentImage?<img key={currentImage} src={imageUrl(currentImage)} alt={item.title+' product image '+(activeImage+1)}/>:<div className="markio-product-image-empty"><Package size={52}/><span>No product photos</span></div>}
          {images.length>1&&<><button className="markio-gallery-arrow previous" type="button" onClick={()=>moveImage(-1)} aria-label="Previous image"><ChevronLeft size={19}/></button><button className="markio-gallery-arrow next" type="button" onClick={()=>moveImage(1)} aria-label="Next image"><ChevronRight size={19}/></button><span className="markio-gallery-count">{activeImage+1} / {images.length}</span></>}
          <button className={'markio-save-product '+(saved?'is-saved':'')} type="button" onClick={()=>void toggleSave()} disabled={saveBusy} aria-pressed={saved} aria-label={saved?'Remove saved product':'Save product'}><Heart size={18} fill={saved?'currentColor':'none'}/></button>
        </div>
        {images.length>1&&<div className="markio-product-thumbnails" aria-label="Choose product image">{images.map((path,index)=><button type="button" key={path+'-'+index} className={activeImage===index?'active':''} onClick={()=>setActiveImage(index)} aria-label={'Show product image '+(index+1)} aria-pressed={activeImage===index}><img src={imageUrl(path)} alt=""/></button>)}</div>}
        {saveMessage&&<p className="markio-save-feedback" role="status">{saveMessage}</p>}
      </section>

      <section className="markio-product-summary">
        <div className="markio-product-meta"><span>{item.category}</span>{item.is_pinned&&<span className="markio-product-featured">Featured listing</span>}</div>
        <h1>{item.title}</h1>
        <p className="markio-product-price">{money(item.price_ngn)}</p>
        <div className="markio-product-divider"/>
        <section className="markio-product-description"><h2>Description</h2><p>{item.description||'No description has been provided for this listing.'}</p></section>
        <div className="markio-product-facts">
          <div><span>Availability</span><strong className={item.availability==='available'?'is-available':''}>{item.availability==='available'?'Available':item.availability==='limited'?'Limited availability':item.availability==='unavailable'?'Unavailable':item.availability}</strong></div>
          <div><span>Fulfilment</span><strong>{item.fulfillment==='both'?'Collection or delivery':item.fulfillment==='collection'?'Collection':item.fulfillment==='delivery'?'Delivery':item.fulfillment}</strong></div>
        </div>

        <section className="markio-seller-card">
          <div className="markio-seller-avatar">{sellerPhoto?<img src={sellerPhoto} alt={sellerName}/>:<span>{initials(sellerName)}</span>}</div>
          <div className="markio-seller-copy"><span className="markio-seller-eyebrow">SOLD BY</span><strong>{sellerName}</strong>{sellerIdentity?.username&&<small>@{sellerIdentity.username}</small>}{item.store?.status==='approved'&&<span className="markio-approved-seller"><ShieldCheck size={13}/> Approved MARKIO seller</span>}</div>
          {sellerIdentity?.public_profile_enabled&&item.store&&<button type="button" className="markio-seller-profile-link" onClick={()=>onOpenSeller(item.store!)}>View profile <ArrowRight size={14}/></button>}
        </section>

        <div className="markio-product-actions">
          <button className="markio-contact-seller" type="button" onClick={()=>onContact(item)}><MessageCircle size={18}/> Contact Seller</button>
          <button className="markio-add-cart" type="button" onClick={()=>onAddToCart(item)}><ShoppingCart size={17}/> Add to Cart</button>
          <button className="markio-product-icon-action" type="button" onClick={()=>onShare(item)} aria-label="Share product"><Share2 size={17}/></button>
          <button className="markio-product-icon-action" type="button" onClick={()=>onReport(item)} aria-label="Report product"><Flag size={17}/></button>
        </div>
        <p className="markio-product-disclaimer">Contact and fulfilment are arranged directly with the seller. Confirm product details before making payment.</p>
      </section>
    </div>

    <section className="markio-you-may-like">
      <div className="markio-product-section-heading"><div><span>MORE TO DISCOVER</span><h2>You May Also Like</h2><p>Products from {item.category} and other student sellers.</p></div><button type="button" onClick={()=>onViewCategory(item.category)}>View All <ArrowRight size={15}/></button></div>
      {relatedLoading?<div className="markio-related-loading">Finding products for you…</div>:related.length?<div className="markio-related-grid">{related.map(product=><button className="markio-related-card" type="button" key={product.id} onClick={()=>onOpenProduct(product)}><span className="markio-related-image">{product.image_paths?.[0]?<img src={imageUrl(product.image_paths[0])} alt={product.title}/>:<Package size={28}/>}</span><span className="markio-related-category">{product.category}</span><strong>{product.title}</strong><b>{money(product.price_ngn)}</b>{product.availability&&<small>{product.availability==='available'?'Available':product.availability}</small>}</button>)}</div>:<div className="markio-related-empty">{relatedError?'Recommendations are temporarily unavailable.':'No other approved products are available yet.'}</div>}
    </section>

    <section className="markio-detail-search">
      <div><span>KEEP EXPLORING MARKIO</span><h2>Looking for something else?</h2><p>Search student products, services and businesses across the marketplace.</p></div>
      <form onSubmit={submitSearch}><label htmlFor="markio-detail-search-input">Search the marketplace</label><div className="markio-detail-search-control"><Search size={18}/><input id="markio-detail-search-input" value={searchTerm} onChange={event=>setSearchTerm(event.target.value)} placeholder="Search products or categories…"/><button type="submit">Search</button></div>{searchError&&<small role="alert">{searchError}</small>}</form>
    </section>

    <div className="markio-mobile-contact-bar"><button type="button" onClick={()=>onContact(item)}><MessageCircle size={18}/> Contact Seller</button><button type="button" onClick={()=>onAddToCart(item)} aria-label="Add to cart"><ShoppingCart size={19}/></button></div>
  </div>;
}
