from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
import cairosvg
N,R,W='#021124','#D22630','#FFFFFF'
src='/home/claude/ft/repo/site/assets/inter.woff2'
F={}
def font(w):
    if w not in F:
        f=TTFont(src); ax={a.axisTag:a for a in f['fvar'].axes}; loc={'wght':w}
        if 'opsz' in ax: loc['opsz']=ax['opsz'].maxValue
        F[w]=instancer.instantiateVariableFont(f,loc)
    return F[w]
def text(s,w,cap,x,base,track=0,fill=N,width=None):
    """cap = cap height in px. width: spread the letters so the word is exactly this wide, edge to edge"""
    f=font(w);gs=f.getGlyphSet();cm=f.getBestCmap();k=cap/f['OS/2'].sCapHeight
    gl=[cm[ord(c)] for c in s]
    def b(g):
        p=BoundsPen(gs);gs[g].draw(p);return p.bounds
    adv=[gs[g].width*k for g in gl]; l=b(gl[0])[0]*k; r=(gs[gl[-1]].width-b(gl[-1])[2])*k
    ink=sum(adv)-l-r
    if width: track=(width-ink)/(len(s)-1)
    X=x-l;out='';pos=[]
    for g,a in zip(gl,adv):
        p=SVGPathPen(gs,lambda v:f'{v:.2f}'.rstrip('0').rstrip('.'));gs[g].draw(TransformPen(p,(k,0,0,-k,X,base)));out+=p.getCommands();bb=b(g);pos.append((X+bb[0]*k,X+bb[2]*k));X+=a+track
    return f'<path fill="{fill}" d="{out}"/>',ink+track*(len(s)-1),pos
def svg(w,h,b,bg=None): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:g} {h:g}" role="img" aria-label="First-Time Homebuyers">'+(f'<rect width="{w:g}" height="{h:g}" fill="{bg}"/>' if bg else '')+b+'</svg>'
def mark(x,y,s,ink,door,roof):
    # FT standing under one roof. The T's stem is the red front door.
    u=s/100
    P=lambda pts:'M'+' '.join(f'{x+a*u:.2f} {y+b*u:.2f}' for a,b in pts)+'Z'
    return (f'<path fill="{roof}" d="{P([(50,4),(98,42),(98,56),(50,18),(2,56),(2,42)])}"/>'
      f'<path fill="{ink}" d="{P([(16,54),(46,54),(46,66),(29,66),(29,72),(43,72),(43,83),(29,83),(29,98),(16,98)])}"/>'
      f'<path fill="{ink}" d="{P([(50,54),(86,54),(86,66),(50,66)])}"/><path fill="{door}" d="{P([(61,70),(75,70),(75,98),(61,98)])}"/>')
def lock(c1,c2,m1,door,roof):  # A: mark and name
    t,w,_=text('First-Time',800,46,118,59,-1.2,c1); h,_,_=text('HOMEBUYERS',800,24.5,118,98,fill=c2,width=w)
    return svg(118.5+w,100,mark(0,0,100,m1,door,roof)+t+h)
def word(c1,c2,roof):  # B: the name alone, a roof over it
    t,w,p=text('FIRST-TIME',900,60,1,106,-1,c1); h,_,_=text('HOMEBUYERS',800,31,1,148,fill=c2,width=w)
    a=w*.5
    return svg(w+2,150,f'<path fill="{roof}" d="M{a:.1f} 0 L{w+1:.1f} 30 V39 L{a:.1f} 10 L1 39 V30Z"/>'+t+h)
def tall(c1,c2,door,roof):  # C: FT house on top, name under it
    s=150;t,w,_=text('First-Time',800,40,1,s+58,-1,c1);h,_,_=text('HOMEBUYERS',800,21,1,s+92,fill=c2,width=w)
    return svg(w+2,s+94,mark((w-s)/2,0,s,c1,door,roof)+t+h)
out={'a':lock(N,R,N,R,R),'a-w':lock(W,W,W,R,W),'b':word(N,R,R),'b-w':word(W,W,R),'c':tall(N,R,R,R),'c-w':tall(W,W,R,W)}
out['icon']=svg(100,100,mark(17,15,66,W,R,W),N)
import os
for k,v in out.items(): open(k+'.svg','w').write(v)
from PIL import Image; import io
S=Image.new('RGB',(1500,900),'#fff')
def paste(k,x,y,w,bg):
    im=Image.open(io.BytesIO(cairosvg.svg2png(bytestring=out[k].encode(),output_width=w))).convert('RGBA');b=Image.new('RGBA',(w+80,im.height+80),bg);b.alpha_composite(im,(40,40));S.paste(b.convert('RGB'),(x,y))
for i,k in enumerate('abc'):
    w=[400,400,260][i];paste(k,i*500,20,w,'#fff');paste(k+'-w',i*500,400,w,N)
paste('icon',0,700,120,'#fff');paste('icon',220,740,60,'#fff');paste('a',420,720,190,'#fff');paste('b',750,720,170,'#fff')
S.save('/tmp/logo.png')
