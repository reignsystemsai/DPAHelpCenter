// PREVIEW ONLY: sample member data, no real account, nothing is charged.
(function(){
  var hub=new URLSearchParams(location.search).get('hub')||'credit';
  var H={credit:['credit repair','Credit Leve',1200],realestate:['real estate','Realtor Leve',4700],mortgage:['mortgage','Lender Leve',7900]}[hub];
  try{localStorage.setItem('ph_ws_session','preview-token');}catch(e){}
  var pipe={email:'member@example.com',workspace:{id:'w',name:'Sample Member',company:'Sample Company',industry:H[0],city:'Atlanta',state:'GA',department:H[1],billing_status:'trialing',ready_label:'Ready',lead_package:0},
    calendar:{notify_email:'member@example.com',notify_phone:'4045550199',setup_done_at:'x',rules:[{weekday:1,start_time:'09:00:00',end_time:'17:00:00'},{weekday:3,start_time:'09:00:00',end_time:'17:00:00'},{weekday:5,start_time:'12:00:00',end_time:'18:00:00'}]},
    leads:[],steps:[],progress:[],leadsThisMonth:0,shop:{available:4,unit_cents:H[2],credit_cents:0,purchases:[]},agreement:hub==='realestate'?null:undefined};
  var prefs={enabled:true,cap:5,used:2,unit_cents:H[2]*2,hub:H[1],bookings:[{starts_at:new Date(Date.now()+864e5).toISOString(),status:'booked',charged_cents:H[2]*2,name:'Maria Lopez',phone:'4045550101'}]};
  var real=window.fetch;
  window.fetch=function(u,o){u=String(u);if(u.indexOf('/functions/v1/')<0)return real(u,o);var b={};try{b=JSON.parse(o&&o.body||'{}')}catch(e){}
    var a=b.action,r=a==='prefs_get'||a==='prefs_save'?prefs:a==='pipeline'?pipe:{ok:true,required:false};
    if(a==='buy_leads'||a==='request_leads'||a==='prefs_save'||a==='hours_save')r=Object.assign({},r,{preview:'Preview only: nothing was charged or saved.'});
    return Promise.resolve(new Response(JSON.stringify(r),{status:200,headers:{'Content-Type':'application/json'}}));};
  window.Stripe=function(){return{elements:function(){return{create:function(){return{mount:function(){},on:function(){}}}}},confirmSetup:function(){return Promise.resolve({})}}};
})();
