const themes=['device','light','field','dark'];
const labels={device:'Follow device',light:'BCI Classic',field:'Field',dark:'Dark'};

export function bindTheme({root,button,systemTheme,getChoice,setChoice}){
 let choice;
 try{choice=getChoice();}catch{}
 if(!themes.includes(choice))choice='device';
 function applyTheme(){
  root.dataset.theme=choice==='dark'||choice==='device'&&systemTheme.matches?'dark':'light';
  root.dataset.field=String(choice==='field');
  button.textContent='Theme · '+labels[choice];
  button.setAttribute('aria-label','Change theme. Current: '+button.textContent);
 }
 button.addEventListener('click',()=>{
  choice=themes[(themes.indexOf(choice)+1)%themes.length];
  try{setChoice(choice);}catch{}
  applyTheme();
 });
 systemTheme.addEventListener?.('change',applyTheme);
 applyTheme();
 return applyTheme;
}
