import glob,io,re,cairosvg
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from PIL import Image
N,R,W,P='#021124','#D22630','#FFFFFF','#A9C0DF'
B='node_modules/@fontsource'
SRC={'arch':B+'-variable/archivo/files/archivo-latin-standard-normal.woff2','unb':B+'-variable/unbounded/files/unbounded-latin-wght-normal.woff2','sora':B+'-variable/sora/files/sora-latin-wght-normal.woff2','mich':B+'/michroma/files/michroma-latin-400-normal.woff2','lex':B+'-variable/lexend/files/lexend-latin-wght-normal.woff2'}
C={}
def font(n,**ax):
    k=(n,tuple(ax.items()))
    if k not in C:
        f=TTFont(SRC[n]); C[k]=instancer.instantiateVariableFont(f,{a.axisTag:ax.get(a.axisTag,a.defaultValue) for a in f['fvar'].axes}) if 'fvar' in f else f
    return C[k]
def text(f,s,cap,x,base,fill,width=None,track=0,anchor='l'):
    gs=f.getGlyphSet();cm=f.getBestCmap()
    def b(g):
        p=BoundsPen(gs);gs[g].draw(p);return p.bounds
    k=cap/b(cm[ord('H')])[3]; gl=[cm[ord(c)] for c in s]; l=b(gl[0])[0]*k; r=(gs[gl[-1]].width-b(gl[-1])[2])*k; ink=sum(gs[g].width for g in gl)*k-l-r
    if width: track=(width-ink)/(len(s)-1)
    tot=ink+track*(len(s)-1); X=x-l-(tot/2 if anchor=='m' else 0); o=''
    for g in gl:
        p=SVGPathPen(gs,lambda v:f'{v:.2f}'.rstrip('0').rstrip('.'));gs[g].draw(TransformPen(p,(k,0,0,-k,X,base)));o+=p.getCommands();X+=gs[g].width*k+track
    return f'<path fill="{fill}" d="{o}"/>',tot
def ln(d,c,w,cap='butt',join='miter'): return f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="{cap}" stroke-linejoin="{join}" stroke-miterlimit="10"/>'
def g(x,y,s,b): return f'<g transform="translate({x:g} {y:g}) scale({s:g})">{b}</g>'
# ---- Six marks on a 100 x 100 field. a = main ink, r = accent, bg = what shows through
def tracks(a,r,bg):      # 1. Three parallel lines draw both letters. One of them is red all the way.
    o='';w=5.2
    for i,c in enumerate((a,r,a)):
        d=i*8.6
        o+=ln(f'M{4+d} 98V{4+d}H46',c,w)
    o+=ln('M24 50H42',a,w)+ln('M24 58.6H42',r,w)
    o+=ln('M54 6.6H98',a,w) if 0 else ''
    o+=ln('M54 4H98',a,w)+ln('M54 12.6H76V98',r,w)+ln('M76 12.6H98',r,w)+ln('M54 21.2H67.4V98',a,w)+ln('M98 21.2H84.6V98',a,w)
    return o
def oneline(a,r,bg):     # 2. One unbroken line: up the F, over the roof, down the wall. The T stands inside.
    return ln('M10 97V44L50 8L90 44V97',a,7)+ln('M10 66H34',a,7)+ln('M45 50H77',r,7)+ln('M61 50V97',r,7)
def outline(a,r,bg):     # 3. Outlined letters with a red line running inside them
    F='M4 97V4H47V25H27V42H43V62H27V97Z';T='M53 4H97V25H86V97H64V25H53Z'
    return ln(F,a,4.6)+ln(T,a,4.6)+ln('M15.5 86V14.5H37M15.5 52H33',r,4)+ln('M62.5 14.5H87.5M75 14.5V86',r,4)
def horizon(a,r,bg):     # 4. Solid letters that break into lines toward the ground
    F='M3 3H47V24H27V40H43V60H27V97H3Z';T='M53 3H97V24H87V97H63V24H53Z'
    cuts=[(50,1.6),(58,2.4),(66,3.3),(74.5,4.2),(83.5,5.2),(93,6)]
    o=f'<path fill="{a}" d="{F}{T}"/>'+''.join(f'<rect x="0" y="{y}" width="100" height="{h}" fill="{bg}"/>' for y,h in cuts)
    return o+f'<path fill="{r}" d="M53 3H97V9.5H53ZM3 3H47V9.5H3Z"/><path fill="{bg}" d="M0 9.5H100V12H0Z"/>'
def roofbar(a,r,bg):     # 5. The top bars of F and T tilt up and meet as a roof, in three lines
    o='';w=5
    for i,c in enumerate((a,r,a)):
        d=i*9.2; y=40+d*1.18
        o+=ln(f'M{6+d} 98V{y:.1f}L50 {6+d*1.32:.1f}L{94-d} {y:.1f}'+('' if i else ''),c,w)
    return o+ln('M24.4 74H40',a,w)+ln('M50 48V98',a,w)+ln('M59.2 56V98',r,w)
def fold(a,r,bg):        # 6. Ribbon: angled cuts, F and T share one ribbon with a thin light line between
    return f'<path fill="{a}" d="M3 98V22L22 3H97L78 22H27V40H60L46 58H27V98Z"/><path fill="{r}" d="M64 30H88V98H64Z" opacity="0"/>'+ln('M67 28V98M75.5 28V98M84 28V98',r,4.6)
A8=font('arch',wght=800,wdth=125);A6=font('arch',wght=600,wdth=125);U8=font('unb',wght=700);U5=font('unb',wght=500);S8=font('sora',wght=800);S6=font('sora',wght=600);MI=font('mich');L8=font('lex',wght=800);L5=font('lex',wght=500)
def lock(m,f1,f2,c,cap=38,cap2=17,tr=0,gap=22,ms=100):
    a,r,bg,sub=c; t,w=text(f1,'FIRST-TIME',cap,ms+gap,(100-(cap+cap2+17))/2+cap,a,track=tr); h,_=text(f2,'HOMEBUYERS',cap2,ms+gap,(100+(cap+cap2+17))/2,sub,width=w)
    return ms+gap+w+1,100,g(0,(100-ms)/2,ms/100,m(a,r,bg))+t+h
LIGHT=(N,R,W,N);DARK=(W,R,N,W)
SET=[('1',tracks,A8,A6,{}),('2',oneline,L8,L5,{}),('3',outline,U8,U5,dict(cap=33,cap2=15)),('4',horizon,A8,A6,{}),('5',roofbar,S8,S6,{}),('6',fold,MI,MI,dict(cap=32,cap2=14))]
def doc(w,h,b,bg=None): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.1f} {h:.1f}" role="img" aria-label="First-Time Homebuyers">'+(f'<rect width="{w}" height="{h}" fill="{bg}"/>' if bg else '')+b+'</svg>'
out={}
for n,m,f1,f2,kw in SET:
    out[n]=doc(*lock(m,f1,f2,LIGHT,**kw));out[n+'-w']=doc(*lock(m,f1,f2,DARK,**kw));out[n+'-i']=doc(100,100,g(20,20,.6,m(*DARK[:3])),N)
if __name__=='__main__':
    for k,v in out.items(): open(k+'.svg','w').write(v)
    S=Image.new('RGB',(1700,1380),'#fff')
    def paste(k,x,y,w,bg):
        im=Image.open(io.BytesIO(cairosvg.svg2png(bytestring=out[k].encode(),output_width=w))).convert('RGBA');b=Image.new('RGBA',(w+60,im.height+60),bg);b.alpha_composite(im,(30,30));S.paste(b.convert('RGB'),(x,y))
    for i,(n,*_) in enumerate(SET): y=i*228;paste(n,0,y,560,'#fff');paste(n+'-w',640,y,520,N);paste(n+'-i',1240,y+10,130,'#fff');paste(n,1420,y+30,200,'#fff')
    S.save('/tmp/logo2.png')
