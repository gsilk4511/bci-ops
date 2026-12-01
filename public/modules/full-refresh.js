// Store navigation only, not form contents, financial data, or credentials.
const key='bci-reload-navigation-v1';
export function rememberRefresh(storage,selection,now=Date.now()){
 try{storage?.setItem(key,JSON.stringify({...selection,savedAt:now}));}catch{}
}
export function consumeRefresh(storage,{email,path,now=Date.now()}){
 try{
  const raw=storage?.getItem(key);
  storage?.removeItem(key);
  const value=JSON.parse(raw);
  if(value?.email!==email||value?.path!==path||!Number.isFinite(value.savedAt)||value.savedAt>now||now-value.savedAt>120000)return null;
  return value;
 }catch{return null;}
}
