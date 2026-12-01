window.uploadWebinarVideo = async function ({ supabaseUrl, token, path, file, onProgress }) {
  const type = ({mp4:"video/mp4",mov:"video/quicktime",webm:"video/webm"})[file.name.split(".").pop().toLowerCase()];
  if (!type || file.size===0) throw new DOMException("Choose a nonempty MP4, MOV, or WebM file.", "InvalidWebinarVideo");
  if (file.size>1073741824) throw new DOMException("Choose a video under 1 GB.", "InvalidWebinarVideo");
  const host = new URL(supabaseUrl).hostname.replace(".supabase.co",".storage.supabase.co");
  const endpoint = new URL("https://"+host+"/storage/v1/upload/resumable");
  const headers = { Authorization:"Bearer "+token, "Tus-Resumable":"1.0.0" };
  const encode = value => btoa(String.fromCharCode(...new TextEncoder().encode(value)));
  const metadata = {bucketName:"webinar-videos",objectName:path,contentType:type,cacheControl:"3600"};
  const created = await fetch(endpoint,{method:"POST",headers:{...headers,"Upload-Length":String(file.size),
    "Upload-Metadata":Object.entries(metadata).map(([k,v])=>k+" "+encode(v)).join(",")}});
  if (!created.ok) throw Error("Storage rejected the upload ("+created.status+"). Check the file size and manager access.");
  const location = created.headers.get("Location");
  if (!location) throw Error("Storage did not return an upload location.");
  const upload = new URL(location,endpoint);
  if (upload.origin!==endpoint.origin) throw Error("Invalid storage upload location.");
  let offset=0, retries=0;
  while (offset<file.size) {
    const chunk = file.slice(offset,offset+6*1024*1024);
    const response = await new Promise(resolve=>{
      const request=new XMLHttpRequest();
      request.open("PATCH",upload);
      for(const [name,value] of Object.entries({...headers,"Upload-Offset":String(offset),
        "Content-Type":"application/offset+octet-stream"}))request.setRequestHeader(name,value);
      request.upload.addEventListener("progress",event=>{
        onProgress?.(Math.floor(100*(offset+event.loaded)/file.size));
      });
      request.addEventListener("load",()=>resolve({
        ok:request.status>=200&&request.status<300,
        status:request.status,
        offset:request.getResponseHeader("Upload-Offset")
      }));
      request.addEventListener("error",()=>resolve(null));
      request.addEventListener("abort",()=>resolve(null));
      request.send(chunk);
    });
    if (response?.ok) {
      const next=Number(response.offset);
      if (next!==offset+chunk.size) throw Error("Storage reported an unexpected upload size.");
      offset=next; retries=0; onProgress?.(Math.floor(100*offset/file.size));
    } else {
      if (++retries>3 || (response && response.status<500 && ![408,409,429].includes(response.status)))
        throw Error("Storage could not complete the upload"+(response?" ("+response.status+")":"")+".");
      await new Promise(resolve=>setTimeout(resolve,retries*500));
      const head = await fetch(upload,{method:"HEAD",headers}).catch(()=>null);
      const saved=head?.ok ? Number(head.headers.get("Upload-Offset")) : -1;
      if (saved>=offset && saved<=file.size) offset=saved;
    }
  }
};
