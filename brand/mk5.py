import mk,io,cairosvg
from mk import *
V=B+'-variable/'
for k,n in dict(jost='jost',mont='montserrat',out='outfit',fig='figtree').items(): SRC[k]=f'{V}{n}/files/{n}-latin-wght-normal.woff2'
def bounds(f,s,cap):
    return text(f,s,cap,0,0,N)[1]
def mark(f,a,r,x=0,y=0,s=1,rw=4.6):
    # FT sits on the base line; the roof overhangs it evenly on both sides
    cap=57;gapt=5;F_,wf=text(f,'F',cap,0,100,a);T_,wt=text(f,'T',cap,wf+gapt,100,a);w=wf+gapt+wt;o=11;W_=w+2*o
    t=rw/2; import math
    rise=28;half=W_/2;k=t/math.cos(math.atan(rise/half))  # keep the painted peak exactly at y=0
    return g(x+1.4*s,y,s,ln(f'M0 {k+rise:.2f}L{half:.2f} {k:.2f}L{W_:.2f} {k+rise:.2f}',r,rw)+g(o,0,1,F_+T_)),W_+2.8
def logo(fn,w1,w2,wm,a,r,sub,cap1=51,gap=17):
    f1=font(fn,wght=w1);f2=font(fn,wght=w2);m,W_=mark(font(fn,wght=wm),a,r);x=W_+24
    t,w=text(f1,'FIRST-TIME',cap1,x,cap1,a,track=.6);h,_=text(f2,'HOMEBUYERS',100-cap1-gap,x,100,sub,width=w)
    return doc(x+w+.5,100.4,m+t+h)
def icon(fn,wm):
    m,W_=mark(font(fn,wght=wm),W,R,rw=6);s=.6;return doc(100,100,g((100-W_*s)/2,20,s,m),N)
SETS=[('1','mont',560,430,560),('2','jost',500,400,500),('3','out',500,400,500)]
out={}
for n,fn,a,b,c in SETS: out[n]=logo(fn,a,b,c,N,R,N);out[n+'-w']=logo(fn,a,b,c,W,R,W);out[n+'-i']=icon(fn,c)
for k,v in out.items(): open(k+'.svg','w').write(v)
S=Image.new('RGB',(1700,640),'#fff')
def paste(k,x,y,w,bg):
    im=Image.open(io.BytesIO(cairosvg.svg2png(bytestring=out[k].encode(),output_width=w))).convert('RGBA');b=Image.new('RGBA',(w+60,im.height+60),bg);b.alpha_composite(im,(30,30));S.paste(b.convert('RGB'),(x,y))
for i,(n,*_) in enumerate(SETS): y=i*210;paste(n,0,y,560,'#fff');paste(n+'-w',640,y,520,N);paste(n+'-i',1240,y,130,'#fff');paste(n,1420,y+30,200,'#fff')
S.save('/tmp/logo5.png')
