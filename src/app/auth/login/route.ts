import { NextResponse } from 'next/server';
import { publicBaseUrl } from '@/lib/config';
import { newPocketBase } from '@/lib/pocketbase';
import { logins, LOGIN_TTL } from '@/lib/login';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 const base=publicBaseUrl(),secure=base.startsWith('https:'),returnTo=new URL(request.url).searchParams.get('returnTo')==='/capture'?'/capture':'/admin';
 try{
  const pb=newPocketBase();const methods=await pb.collection('users').listAuthMethods({fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(15000)})});
  const provider=methods.oauth2.providers.find(p=>p.name==='oidc');if(!provider)throw new Error('OIDC unavailable');
  const redirect=`${base}/auth/callback`,pending=logins.create(provider.codeVerifier,redirect,returnTo);
  const authorization=new URL(provider.authURL);authorization.searchParams.set('redirect_uri',redirect);authorization.searchParams.set('state',pending.state);
  const response=NextResponse.redirect(authorization);response.headers.set('Cache-Control','no-store');
  response.cookies.set(secure?'__Host-notes_login':'notes_login',pending.id,{httpOnly:true,secure,sameSite:'lax',path:'/',maxAge:LOGIN_TTL});return response;
 }catch{return NextResponse.redirect(`${base}${returnTo}?login_error=unavailable`);}
}
