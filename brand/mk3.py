import mk,io,cairosvg
from mk import *
V=B+'-variable/'
SRC.update(jost=V+'jost/files/jost-latin-wght-normal.woff2',cor=V+'cormorant-garamond/files/cormorant-garamond-latin-wght-normal.woff2',mont=V+'montserrat/files/montserrat-latin-wght-normal.woff2',marc=B+'/marcellus/files/marcellus-latin-400-normal.woff2',ten=B+'/tenor-sans/files/tenor-sans-latin-400-normal.woff2')
def m1(a,r,bg):  # the house draws the F; the T stands inside as a slim doorway
    return ln('M9 96V41L50 7L91 41V96',a,4)+ln('M9 63H33',a,4)+ln('M42 48H82M42 48V48',r,2.6)+ln('M42 54.2H58.6V96M82 54.2H65.4V96',r,2.6)
def m2(a,r,bg):  # serif monogram, one hairline roof
    f=font('cor',wght=600);F_,w=text(f,'F',50,14,94,a);T_,_=text(f,'T',50,46,94,a)
    return ln('M4 38L50 6L96 38',r,2.6)+F_+T_+''
def m3(a,r,bg):  # quiet solid house; letters cut out, a red hairline in the T only
    return f'<path fill="{a}" d="M50 3L95 38V97H5V38Z"/>'+ln('M24 84V46H45M24 64H41',bg,5)+ln('M52 46H79M65.5 46V84',bg,5)+ln('M52 46H79M65.5 46V84',r,1.7)
def m4(a,r,bg):  # F and T share one level line under the roof; the T's stem is a fine pair
    return ln('M6 36L50 5L94 36',a,3.4)+ln('M18 96V50H82',a,3.4)+ln('M18 71H42',a,3.4)+ln('M60.2 50V96M67 50V96',r,2.6)
def m5(a,r,bg):  # tall arched doorway: F on the wall, T as the door frame
    return ln('M12 97V50A38 38 0 0 1 88 50V97',a,3.6)+ln('M12 62H36',a,3.6)+ln('M44 47H80',r,2.6)+ln('M58.8 47V97M65.2 47V97',r,2.6)
def b1(a,r,bg):  # both letters in fine pairs: the house wall is the F, the doorway is the T
    return ln('M8 97V41L50 7L92 41V97',a,2.8)+ln('M15 97V44.4L50 16L85 44.4V97',a,2.8)+ln('M15 62H36M15 69H36',a,2.8)+ln('M43 49H79M43 56H57.5V97M79 56H64.5V97',r,2.8)
def b4(a,r,bg):  # both letters in pairs, sharing one level line under the roof
    return ln('M5 36L50 5L95 36',a,3)+ln('M17 97V49H85',a,2.8)+ln('M24 97V56H58V97M85 56H65V97',a,2.8).replace('V97M85','V97M85')+ln('M24 70H42M24 77H42',a,2.8)+ln('M61.5 56V97',r,2.2)+ln('M20.5 97V52.5H85',r,2.2)
def b5(a,r,bg):  # arched doorway, both letters in pairs
    return ln('M11 97V46A39 39 0 0 1 89 46V97',a,2.8)+ln('M18 97V46A32 32 0 0 1 82 46V97',a,2.8)+ln('M18 60H38M18 67H38',a,2.8)+ln('M44 45H76M44 52H56.5V97M76 52H63.5V97',r,2.8)
J4=font('jost',wght=400);MA=font('marc');M5=font('mont',wght=500);M4=font('mont',wght=400);TE=font('ten')
SET=[('1',b1,TE,J4,dict(cap=33,cap2=14.5)),('2',m1,TE,J4,dict(cap=33,cap2=14.5)),('3',b5,MA,J4,dict(cap=33,cap2=14.5)),('4',b4,M5,M4,dict(cap=31,cap2=14)),('5',m2,MA,J4,dict(cap=33,cap2=14.5))]
out={}
def lk(m,f1,f2,c,cap,cap2):
    a,r,bg,sub=c;gap=26;y=(100-cap-cap2-18)/2+4
    t,w=text(f1,'FIRST-TIME',cap,100+gap,y+cap,a,track=1.4);h,_=text(f2,'HOMEBUYERS',cap2,100+gap,y+cap+18+cap2,sub,width=w)
    return 100+gap+w+1,100,m(a,r,bg)+t+h
for n,m,f1,f2,kw in SET:
    out[n]=doc(*lk(m,f1,f2,(N,R,W,'#33466B'),**kw));out[n+'-w']=doc(*lk(m,f1,f2,(W,'#E8505A' if 0 else R,N,'#CBDAF0'),**kw));out[n+'-i']=doc(100,100,g(20,19,.6,m(W,R,N)),N)
for k,v in out.items(): open(k+'.svg','w').write(v)
S=Image.new('RGB',(1700,1100),'#fff')
def paste(k,x,y,w,bg):
    im=Image.open(io.BytesIO(cairosvg.svg2png(bytestring=out[k].encode(),output_width=w))).convert('RGBA');b=Image.new('RGBA',(w+60,im.height+60),bg);b.alpha_composite(im,(30,30));S.paste(b.convert('RGB'),(x,y))
for i,(n,*_) in enumerate(SET): y=i*216;paste(n,0,y,560,'#fff');paste(n+'-w',640,y,520,N);paste(n+'-i',1240,y+10,130,'#fff');paste(n,1420,y+30,200,'#fff')
S.save('/tmp/logo3.png')
