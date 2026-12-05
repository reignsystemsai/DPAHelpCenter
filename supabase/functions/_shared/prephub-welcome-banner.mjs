import fontData from "./prephub-banner-fonts.mjs";

const width = 900;
const height = 420;
const navy = [8,31,92];
const red = [210,38,48];
const blue = [159,197,255];
const white = [255,255,255];

const crcTable = Uint32Array.from({length:256}, (_, byte) => {
  let value = byte;
  for (let bit=0; bit<8; bit++) value = (value&1 ? 0xedb88320 : 0) ^ (value>>>1);
  return value >>> 0;
});

function chunk(name, payload) {
  const block = new Uint8Array(12 + payload.length);
  const integers = new DataView(block.buffer);
  integers.setUint32(0,payload.length);
  block.set(new TextEncoder().encode(name),4);
  block.set(payload,8);
  let crc = 0xffffffff;
  for (const byte of block.subarray(4,-4)) crc = crcTable[(crc ^ byte) & 255] ^ (crc>>>8);
  integers.setUint32(block.length-4,crc ^ 0xffffffff);
  return block;
}

async function loadFont(font) {
  const compressed = Uint8Array.from(atob(font.deflate),character => character.charCodeAt(0));
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate"));
  return {...font,pixels:new Uint8Array(await new Response(stream).arrayBuffer())};
}

let fonts;
function bannerFont(name) {
  fonts ||= Object.fromEntries(Object.entries(fontData).map(([key,value]) => [key,loadFont(value)]));
  return fonts[name];
}

export async function renderWelcomeBanner(firstName, state) {
  const [label,headline,subline] = await Promise.all(["label","headline","subline"].map(bannerFont));
  const bytes = new Uint8Array(height * (width*3+1));
  const at = (x,y) => y*(width*3+1)+x*3+1;
  const fill = (left,top,right,bottom,color) => {
    for(let y=top;y<bottom;y++) for(let x=left;x<right;x++) bytes.set(color,at(x,y));
  };
  fill(0,0,width,height,navy);
  fill(62,117,206,121,red);
  const glyph = (font,character) => font.glyphs[character] || font.glyphs["?"];
  const measure = (font,value) => Array.from(value).reduce((sum,ch)=>sum+glyph(font,ch)[2],0);
  function draw(font,value,left,top,color) {
    for(const character of value) {
      const [start,span,advance] = glyph(font,character);
      for(let y=0;y<font.height;y++) for(let x=0;x<span && left+x<width;x++){
        const alpha=font.pixels[start+y*span+x];
        if(!alpha)continue;
        const offset=at(left+x,top+y);
        for(let c=0;c<3;c++) bytes[offset+c]=Math.round((color[c]*alpha+bytes[offset+c]*(255-alpha))/255);
      }
      left+=advance;
    }
  }
  const region = state==="FL" ? ["FLORIDA","$35,000"] : state==="GA" ? ["GEORGIA","$12,500"] : null;
  const name = String(firstName || "").trim().replace(/\s+/g," ");
  const printable = /^[\p{L}\p{M} ’'\-]{1,25}$/u.test(name) ? name.normalize("NFC") : "Homebuyer";
  const displayName = Array.from(printable).every(ch=>headline.glyphs[ch])
    ? printable : printable.normalize("NFKD").replace(/[^a-zA-Z '\-]/g,"") || "Homebuyer";
  const firstLine = displayName + ", you're closer";
  const firstWords = measure(headline,firstLine) < width-124 ? firstLine : displayName + ",";
  draw(label,region ? "DPA HELP CENTER · " + region[0] : "DPA HELP CENTER",62,69,blue);
  draw(headline,firstWords,62,148,white);
  draw(headline,firstWords===firstLine ? "than you think." : "you're closer than you think.",62,208,white);
  draw(subline,region ? "Up to " + region[1] + " toward your down payment" : "Down payment assistance may be available.",62,301,blue);
  if(region)draw(subline,"and closing costs.",62,342,blue);
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0,width);view.setUint32(4,height);header[8]=8;header[9]=2;
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
  const body = new Uint8Array(await new Response(stream).arrayBuffer());
  return new Uint8Array(await new Blob([
    new Uint8Array([137,80,78,71,13,10,26,10]),chunk("IHDR",header),chunk("IDAT",body),chunk("IEND",new Uint8Array())
  ]).arrayBuffer());
}
