const previewSlots = ['2026-12-16','2026-12-17','2026-12-18','2026-12-21','2026-12-22','2027-01-04','2027-01-05']
  .flatMap(day => ['19:00','19:30','20:00','20:30'].map(time => day + 'T' + time + ':00Z'));
window.fetch = async (_request, init) => {
  const body = JSON.parse(init.body);
  if (body.action === 'book') {
    return Response.json({booking:{slot:body.slot,method:body.method,completed:false}});
  }
  if (body.action === 'list') {
    if (location.hash === '#video-confirmed') return Response.json({booking:{slot:'2027-01-05T19:00:00Z',method:'video',completed:false}});
    if (location.hash === '#confirmed') return Response.json({booking:{slot:previewSlots[0],method:'phone',completed:false}});
    return Response.json({slots:previewSlots});
  }
  return Response.json({error:'The video room is disabled in this preview.'},{status:403});
};
