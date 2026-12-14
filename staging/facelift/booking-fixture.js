const previewSlots = ['2026-12-16T19:00:00Z','2026-12-16T19:30:00Z','2026-12-16T20:00:00Z','2026-12-16T20:30:00Z'];
window.fetch = async (_request, init) => {
  const body = JSON.parse(init.body);
  if (body.action === 'book') {
    return Response.json({booking:{slot:body.slot,method:body.method,completed:false}});
  }
  if (body.action === 'list') {
    if (location.hash === '#confirmed') return Response.json({booking:{slot:previewSlots[0],method:'phone',completed:false}});
    return Response.json({slots:previewSlots});
  }
  return Response.json({error:'The video room is disabled in this preview.'},{status:403});
};
