const levels = ['Responded on Instagram / ManyChat','Clicked the website link','Completed the readiness form','Working in PrepHub','Started the 1003 application','Completed the application','Booked a live call with Doug','Had a live call with Doug'];
const leads = [
 ['Maya Bennett','Instagram','—',1,'Dec 12',''],
 ['Jordan Ellis','Instagram','—',2,'Dec 13',''],
 ['Sofia Ramirez','Google','50%',3,'Dec 11','Orlando, FL'],
 ['Camila Brooks','Shared / Direct','75%',3,'Dec 12','Tampa, FL'],
 ['Nia Carter','Instagram','50%',4,'Dec 13','Jacksonville, FL'],
 ['Ethan Reed','Google','75%',4,'Dec 12','Marietta, GA'],
 ['Avery Collins','Google','100%',5,'Dec 13','Savannah, GA'],
 ['Elena Morales','Shared / Direct','100%',5,'Dec 12','Miami, FL'],
 ['Marcus Hill','Google','100%',6,'Dec 12','Atlanta, GA'],
 ['Taylor Nguyen','Shared / Direct','100%',7,'Dec 13','Tallahassee, FL'],
 ['Jasmine Parker','Instagram','100%',7,'Dec 12','Decatur, GA'],
 ['Devin Mitchell','Google','100%',8,'Dec 13','St. Petersburg, FL'],
];
const escapeHtml = text => String(text).replace(/[&<>"']/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
function ladder(lead) {
 return window.ManagerEngagementLadder.render({level:lead[3],reached_at:new Date(lead[4]+' 2026 16:00 UTC').toISOString()},false,escapeHtml);
}
function displayDetail(index) {
 const lead = leads[index] || leads[10];
 document.getElementById('buyer-name').textContent = lead[0];
 document.getElementById('buyer-profile').textContent = [lead[5],lead[1],lead[2]==='—'?'No readiness score':lead[2]+' readiness'].filter(Boolean).join(' · ');
 document.getElementById('buyer-level').innerHTML = '<strong>'+levels[lead[3]-1]+'</strong>'+ladder(lead);
 document.getElementById('stages').innerHTML = levels.map((label,i) => {
   const current=i+1===lead[3];
   return `<li ${current?'aria-current="step"':''}><span class="step-number">${i+1}</span><span>${label}</span><span>${current?lead[4]+', 2026':''}</span></li>`;
 }).join('');
}
function show() {
 const [section, id] = location.hash.slice(1).split('=');
 const active = ['rows','detail','summary'].includes(section) ? section : 'rows';
 document.querySelectorAll('main section').forEach(panel => {panel.hidden=panel.id!==active;});
 document.querySelectorAll('.tabs a').forEach(tab => {tab.setAttribute('aria-current',tab.hash==='#'+active?'page':'false');});
 if(active==='detail')displayDetail(Number(id));
 window.scrollTo(0,0);
}
document.querySelector('#rows tbody').innerHTML = leads.map((lead,i) =>
 `<tr><td><a href="#detail=${i}">${lead[0]}</a></td><td><span class="source">${lead[1]}</span></td><td>${lead[2]}</td><td>${ladder(lead)}</td></tr>`).join('');
document.querySelector('#summary tbody').innerHTML = levels.map((label,i) => {
 const count = leads.filter(lead=>lead[3]===i+1).length;
 return `<tr><td>${i+1}</td><td>${label}</td><td><b class="count">${count}</b><span class="summary-bar" style="width:${count*24}px" aria-hidden="true"></span></td></tr>`;
}).join('');
document.getElementById('sample-total').textContent=leads.length+' sample leads · One count per lead';
window.addEventListener('hashchange',show);
show();
