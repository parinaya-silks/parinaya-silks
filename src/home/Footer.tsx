import {AnalyticsPreferencesButton} from '../analytics/Consent.tsx';
import {DeveloperCredit} from '../components/DeveloperCredit.tsx';
import {BRAND_UPPER} from '../config/brand.ts';
import {BrandLogo} from '../components/BrandLogo.tsx';
import {useStoreContent,usePublicContact} from '../content/public.tsx';
import {FooterContactBlock} from '../contact/ContactPresentation.tsx';
import {HomeLink} from './parts.tsx';
import {ShoppingBag} from 'lucide-react';
export function HomeFooter({onNavigate}:{onNavigate:(p:string)=>void}){const {content}=useStoreContent(),contact=usePublicContact();return <footer className="home-footer"><div className="home-container"><div className="home-footer-grid"><div><div className="home-footer-brand"><BrandLogo decorative className="w-9 h-9"/><span>{BRAND_UPPER}</span></div>{content.textSections?.['footer-brand']?.text&&<p>{content.textSections['footer-brand'].text}</p>}<FooterContactBlock contact={contact}/></div><div className="home-payment-note"><h2><ShoppingBag size={16}/>Cash on Delivery</h2><p>Payment is due on delivery. Online payments are not available.</p>{content.textSections?.['footer-support']?.text&&<p>{content.textSections['footer-support'].text}</p>}</div><nav aria-label="Footer links">{[['/about','About Us'],['/contact','Contact Us'],['/shipping-policy','Shipping Policy'],['/returns-policy','Returns & Exchanges'],['/privacy-policy','Privacy Policy'],['/terms-conditions','Terms & Conditions']].map(([to,label])=><HomeLink key={to} to={to} onNavigate={onNavigate}>{label}</HomeLink>)}<AnalyticsPreferencesButton/></nav></div><small>© {new Date().getFullYear()} PARINAYA SAREES. All rights reserved.</small><DeveloperCredit/></div></footer>;}
