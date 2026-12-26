import mk5,math,io,cairosvg
from mk5 import *
def house(f,a,r,rw=6.2,cap=31,inset=18):
    # 120 wide, 104 tall. The roof overhangs; walls sit well inside it and never touch it. FT stands centered on the floor line.
    W_,H,rise=120,104,36;half=60;k=rw/2/math.cos(math.atan(rise/half))
    b=ln(f'M2 {k+rise:.2f}L{half} {k:.2f}L{W_-2} {k+rise:.2f}',r,rw,'round','round')
    slope=rise/(half-2);xw=inset; top=k+rise-(xw-2)*slope+rw/2/math.cos(math.atan(slope))+14.5
    b+=ln(f'M{xw} {top:.2f}V{H-rw/2}M{W_-xw} {top:.2f}V{H-rw/2}',r,rw,'round')
    F_,wf=text(f,'F',cap,0,65+cap/2,a);gp=cap*.09;T_,wt=text(f,'T',cap,wf+gp,65+cap/2,a);w=wf+gp+wt
    return b+g(half-w/2,0,1,F_+T_)
def tile(f,x=0,y=0,s=1,rx=23):
    k=.6;return g(x,y,s,f'<rect width="100" height="100" rx="{rx}" fill="{N}"/>'+g(50-60*k,50-52*k-1.5,k,house(f,W,R)))
FS={'1':font('mont',wght=800),'2':font('out',wght=800)}
o={}
for n,f in FS.items():
    fn='mont' if n=='1' else 'out';a=font(fn,wght=580 if n=='1' else 560);b=font(fn,wght=430 if n=='1' else 400)
    def name(x,c):
        t,w=text(a,'FIRST-TIME',51,x,51,c,track=.6);h,_=text(b,'HOMEBUYERS',32,x,100,c,width=w);return t+h,w
    t,w=name(124,N);o[n]=doc(124+w+.5,100.4,tile(f)+t)
    s=100/104;t,w=name(120*s+24,W);o[n+'-w']=doc(120*s+24+w+.5,100.4,g(0,0,s,house(f,W,R))+t)
    o[n+'-i']=doc(100,100,tile(f,rx=0))
if __name__=='__main__':
    for k,v in o.items(): open(k+'.svg','w').write(v)
    S=Image.new('RGB',(1560,520),'#fff')
    def paste(k,x,y,w,bg):
        im=Image.open(io.BytesIO(cairosvg.svg2png(bytestring=o[k].encode(),output_width=w))).convert('RGBA');b=Image.new('RGBA',(w+60,im.height+60),bg);b.alpha_composite(im,(30,30));S.paste(b.convert('RGB'),(x,y))
    for i,n in enumerate('12'): y=i*250;paste(n,0,y,560,'#fff');paste(n+'-w',640,y,460,N);paste(n+'-i',1180,y-20 if i else y,190,'#fff');paste(n+'-i',1430,y+20,50,'#fff')
    S.save('/tmp/logo7.png')
