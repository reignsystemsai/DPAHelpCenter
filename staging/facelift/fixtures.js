const managerSession = { preview: true };
const fixtures = (() => {
  const hours = [1, 2, 3, 4, 5].map(weekday => ({weekday, opens: '14:00', closes: '16:00'}));
  const bookings = [
    { id:'fixture-a', name:'Avery Collins', slot:'2027-01-05T19:30:00Z', method:'video', completed_at:null },
    { id:'fixture-b', name:'Nia Carter', slot:'2027-01-06T20:00:00Z', method:'phone', phone:'(555) 010-0192', completed_at:null },
  ];
  const stuck = [
    { lead_id:'a', name:'Avery Collins', track:'prephub', step:'prephub_login', reason:'PrepHub login has not been recorded', due_at:'2026-12-14T21:00:00Z' },
    { lead_id:'b', name:'Nia Carter', track:'dpa', step:'application_finish', reason:'Application started and has not been submitted', delivery_status:'pending', due_at:'2026-12-15T19:00:00Z' },
    { lead_id:'c', name:'Jordan Ellis', track:'prephub', step:'welcome_call', reason:'No welcome call outcome recorded', due_at:'2026-12-15T19:30:00Z' },
  ];
  const report = {
    day:'2026-12-13', tracks:{ dpa:[0,1,0,3,2,2,1,1,0], prephub:[0,2,3,17,10,2,1,0,0] },
    stuck, activity:{ nancy:[{lead_id:'b', step:'application_finish', status:'pending'}], dot:[] },
    calls:{placed:8}, daisy:{status:'paused'}, google:{spend:24.32,currency:'USD',clicks:9,google_leads:2},
  };
  return {hours,bookings,stuck,report};
})();
const supabaseClient = {
  async rpc(name, args) {
    if (name === 'manager_nancy_stuck_steps') return {data:fixtures.stuck};
    if (name === 'manager_prephub_eod') return {data:fixtures.report};
    if (name !== 'doug_booking_owner') return {error:{message:'Preview operation unavailable.'}};
    if (args.p_action === 'save_hours') fixtures.hours = args.p_hours;
    if (args.p_action === 'complete') {
      const booking = fixtures.bookings.find(item => item.id === args.p_booking);
      if (booking) booking.completed_at = new Date().toISOString();
    }
    return {data:{hours:fixtures.hours, bookings:fixtures.bookings}};
  },
};
window.addEventListener('DOMContentLoaded', () => {
  const target = { '#hours':'dougBooking', '#nancy':'nancyStuckLeads', '#report':'dailyLeadReport' }[location.hash];
  if (target) document.getElementById(target).click();
});
