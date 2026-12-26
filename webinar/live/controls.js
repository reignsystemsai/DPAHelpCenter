window.createLiveWebinarControls = function ({ host, send, stage, getName, setName, onOfferClick }) {
  const $ = id => document.getElementById(id);
  const create = (tag,text) => {
    const node=document.createElement(tag);
    if(text)node.textContent=text;
    return node;
  };
  const button = (label,action) => {
    const b=create("button",label);
    b.type="button";
    b.addEventListener("click",action);
    return b;
  };
  // Links the host posts become tappable. Attendee links stay plain text so strangers can't send viewers anywhere.
  function withLinks(text){
    const out=document.createDocumentFragment();
    let from=0;
    for(const match of text.matchAll(/https?:\/\/[^\s<>"]+|(?:[a-z0-9-]+\.)+(?:com|org|gov|net|edu|us|io|co)\b(?:[/?#][^\s<>"]*)?/gi)){
      if(/[@\w.-]/.test(text[match.index-1]||""))continue;
      const shown=match[0].replace(/[.,!?;:)\]]+$/,"");
      let url;
      try{url=new URL(/^https?:/i.test(shown)?shown:"https://"+shown)}catch{continue}
      const link=create("a",shown);
      link.href=url.href;link.target="_blank";link.rel="noopener noreferrer";
      out.append(text.slice(from,match.index),link);
      from=match.index+shown.length;
    }
    out.append(text.slice(from));
    return out;
  }
  let state, attendees=[], strokes=[], drawing=null, stamp={}, queued=Promise.resolve();
  const canvas=$("whiteboard"), context=canvas.getContext("2d");
  function changed(key,value) {
    const next=JSON.stringify(value);
    if(stamp[key]===next)return false;
    stamp[key]=next;
    return true;
  }
  function paint() {
    context.clearRect(0,0,canvas.width,canvas.height);
    context.lineCap="round";
    context.lineWidth=4;
    for(const {color,points} of drawing?[...strokes,drawing]:strokes) {
      context.strokeStyle=color;
      context.beginPath();
      points.forEach(([x,y],index)=>context[index?"lineTo":"moveTo"](x*canvas.width,y*canvas.height));
      context.stroke();
    }
  }
  function render(next,people) {
    if(!next){$("interactions").hidden=true;if(!host){$("live-announcement").hidden=true;$("offer-popup").hidden=true;$("chat-name-dialog").close()}state=null;stamp={};attendees=[];return}
    state=next;
    if(people)attendees=people;
    $("interactions").hidden=false;
    const pane=$("messages");
    if(changed("messages",state.messages)){
      // New comments keep arriving while the host types an answer or reads back; both keep their place.
      const drafts=new Map([...pane.querySelectorAll("input[data-answer]")].map(input=>[input.dataset.answer,input.value]));
      const active=pane.contains(document.activeElement)?document.activeElement:null;
      const typing=active?.dataset.answer, caret=typing?active.selectionStart:0;
      const atEnd=pane.scrollHeight-pane.scrollTop-pane.clientHeight<60, place=pane.scrollTop;
      pane.replaceChildren(...state.messages.map(item=>{
        const row=create("li");
        row.append(create("strong",item.type==="question"?item.name+" asked":item.name)," ",item.name==="Host"?withLinks(item.text):item.text);
        if(item.answer){const answer=create("p","Host answer: ");answer.append(withLinks(item.answer));row.append(answer)}
        const tools=create("div");tools.className="message-tools";
        if(host&&item.type==="chat"&&item.name!=="Host")tools.append(button("Mark as question",()=>command("mark-question",{id:item.id})));
        if(host&&item.type==="question"&&!item.dismissed){
          const form=create("form");
          form.className="controls";
          const input=create("input");
          input.required=true;input.maxLength=400;input.dataset.answer=item.id;input.value=drafts.get(item.id)||"";input.setAttribute("aria-label","Answer to "+item.name);
          const submit=create("button","Answer");
          submit.type="submit";
          form.append(input,submit,button("Dismiss",()=>command("dismiss-question",{id:item.id})));
          form.addEventListener("submit",async event=>{
            event.preventDefault();
            if(await command("answer-question",{id:item.id,answer:input.value})){
              input.value="";
              if(state)render(state);
            }
          });
          row.append(form);
        }
        if(host&&item.dismissed)row.append(create("small"," Dismissed"));
        if(host&&item.name!=="Host")tools.append(
          button("Remove",()=>command("delete-message",{id:item.id})),
          button("Block sender",()=>command("block-sender",{id:item.id})));
        if(tools.childElementCount)row.append(tools);
        return row;
      }));
      const again=typing&&[...pane.querySelectorAll("input[data-answer]")].find(input=>input.dataset.answer===typing);
      if(again){again.focus({preventScroll:true});again.setSelectionRange(caret,caret)}
      pane.scrollTop=atEnd&&!again?pane.scrollHeight:place;
    }
    if(changed("strokes",state.strokes)){strokes=state.strokes;paint()}
    if(changed("offer",state.offer)){
      const offer=state.offer;
      if(host){
        const target=$("offer-view");
        target.replaceChildren();
        if(offer){
          const link=create("a",offer.label);
          link.href=offer.url;link.target="_blank";link.rel="noopener noreferrer";
          target.append(create("p",offer.headline),link);
        }
      }else{
        const popup=$("offer-popup"),link=$("offer-button");
        popup.hidden=!offer;
        if(offer){
          $("offer-headline").textContent=offer.headline;
          link.textContent=offer.label;
          link.href=offer.url;
        }else link.removeAttribute("href");
      }
    }
    const p=state.poll;
    if(changed("poll",host?p:p&&{...p,count:undefined})){
      const poll=$("poll-view");
      poll.replaceChildren();
      if(p){
        poll.append(create("p",p.title));
        if(host||!p.open)poll.append(create("p",p.count+" responses"));
        if(host&&p.responses?.length){
          const list=create("ul");
          list.append(...p.responses.map(value=>create("li",value)));
          poll.append(list);
        }
        if(p.totals){
          const list=create("ul");
          list.append(...p.options.map((label,i)=>create("li",label+" · "+p.totals[i])));
          poll.append(list);
        }
        if(!host&&p.open&&!p.submitted){
          const fields=create("div");
          fields.className="controls";
          if(p.type==="survey"){
            const answer=create("textarea");
            answer.maxLength=280;answer.setAttribute("aria-label","Survey response");
            fields.append(answer,button("Submit answer",()=>command("vote",{answer:answer.value})));
          }else fields.append(...p.options.map((label,index)=>button(label,()=>command("vote",{index}))));
          poll.append(fields);
        }
        if(!host&&p.submitted)poll.append(create("p","Response received."));
      }
    }
    if(!host && changed("announcement",p?.open&&!p.submitted?[p.title,p.type]:null)){
      const panel=$("live-announcement"), items=$("announcement-items");
      items.replaceChildren();
      if(p?.open&&!p.submitted)items.append(button(p.type==="survey"?"Open survey":"Vote in poll",()=>{
        $("poll-view").closest("details").open=true;
        $("poll-view").scrollIntoView({block:"center"});
        $("poll-view").querySelector("button,textarea")?.focus();
        panel.hidden=true;
      }));
      panel.hidden=!items.childElementCount;
    }
    if(host){
      $("attendee-count").textContent=attendees.length+" live";
      if(changed("people",[attendees,state.spotlight])){
        $("attendees").replaceChildren(...attendees.map(person=>{
          const row=create("li",person.name+" · "+person.identity.slice(-4));
          const invite=button("Invite on camera",()=>run(()=>send("stage-invite",{identity:person.identity})));
          invite.disabled=Boolean(state.spotlight);
          row.append(invite);return row;
        }));
        $("end-spotlight").disabled=!state.spotlight;
      }
      if(changed("filters",state.filters)&&document.activeElement!==$("filter-words"))$("filter-words").value=state.filters.join(", ");
    }else{
      $("stage-invitation").hidden=!state.invited;
      $("leave-stage").hidden=!state.onStage;
      stage.sync(state.onStage);
    }
  }
  function run(action) {
    const execute=async()=>{
      try {
        const result=await action();
        $("activity-status").textContent="";
        if(result?.activity)render(result.activity);
        return true;
      } catch(error) {
        $("activity-status").textContent=error.message;
        return false;
      }
    };
    queued=queued.then(execute,execute);
    return queued;
  }
  const command=(name,payload={})=>run(()=>send(host?"host-action":"guest-action",{...payload,command:name}));
  const sendMessage=async()=>{
    if(await command("chat",{text:$("message").value,name:getName?.()}))$("message").value="";
  };
  $("message-form").addEventListener("submit",event=>{
    event.preventDefault();
    if(!host&&!getName()){
      $("chat-name-dialog").showModal();
      $("chat-name").focus();
      return;
    }
    void sendMessage();
  });
  if(!host){
    $("cancel-chat-name").addEventListener("click",()=>$("chat-name-dialog").close());
    $("chat-name-form").addEventListener("submit",event=>{
      event.preventDefault();
      const name=$("chat-name").value.trim();
      if(!name)return;
      setName(name);
      $("chat-name-dialog").close();
      void sendMessage();
    });
    $("offer-button").addEventListener("click",()=>{
      if(state?.offer?.id)onOfferClick?.(state.offer.id);
    });
    $("dismiss-offer").addEventListener("click",()=>{$("offer-popup").hidden=true});
  }
  if(host){
    // A one-line box drops line breaks, which would glue pasted links together.
    $("message").addEventListener("paste",event=>{
      const text=event.clipboardData?.getData("text/plain")||"";
      if(!/[\r\n]/.test(text))return;
      event.preventDefault();
      const box=event.target;
      box.setRangeText(text.trim().replace(/\s*[\r\n]+\s*/g," ").slice(0,Math.max(0,400-box.value.length+box.selectionEnd-box.selectionStart)),box.selectionStart,box.selectionEnd,"end");
    });
    $("filter-form").addEventListener("submit",event=>{event.preventDefault();void command("filter",{words:$("filter-words").value})});
    $("poll-form").addEventListener("submit",event=>{
      event.preventDefault();
      void command("open-poll",{title:$("poll-title").value,type:$("poll-type").value,options:$("poll-options").value});
    });
    $("close-poll").addEventListener("click",()=>command("close-poll"));
    $("offer-form").addEventListener("submit",event=>{
      event.preventDefault();
      void command("offer",{headline:$("offer-headline").value,label:$("offer-label").value,url:$("offer-url").value});
    });
    $("hide-offer").addEventListener("click",()=>command("hide-offer"));
    $("clear-board").addEventListener("click",()=>command("clear-board"));
    $("end-spotlight").addEventListener("click",()=>run(()=>send("stage-end",{})));
    const point=event=>{
      const rect=canvas.getBoundingClientRect();
      return [(event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height].map(value=>+Math.max(0,Math.min(1,value)).toFixed(4));
    };
    canvas.addEventListener("pointerdown",event=>{
      if(drawing)return;
      canvas.setPointerCapture(event.pointerId);
      drawing={color:$("board-color").value,points:[point(event)]};
      paint();
    });
    canvas.addEventListener("pointermove",event=>{
      if(!drawing)return;
      drawing.points.push(point(event));
      paint();
    });
    canvas.addEventListener("pointerup",event=>{
      if(!drawing)return;
      drawing.points.push(point(event));
      const {color,points}=drawing;
      const step=Math.max(1,Math.ceil(points.length/44));
      drawing=null;
      paint();
      void command("stroke",{color,points:points.filter((_,i)=>i%step===0||i===points.length-1)});
    });
    canvas.addEventListener("pointercancel",()=>{drawing=null;paint()});
  }else{
    $("dismiss-announcement").addEventListener("click",()=>{$("live-announcement").hidden=true});
    $("accept-stage").addEventListener("click",()=>run(stage.accept));
    $("decline-stage").addEventListener("click",()=>run(stage.decline));
    $("leave-stage").addEventListener("click",()=>run(stage.decline));
  }
  function setAttendees(people){
    attendees=people;
    if(state)render(state);
  }
  return { render, setAttendees };
};
