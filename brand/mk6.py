import mk5,math,io,cairosvg
from mk5 import *
def hmark(f,a,r,wall,floor=False,rw=4.4):
    # walls stop short of the roof; nothing touches
    cap=48 if not floor else 42;base=100 if not floor else 88
    F_,wf=text(f,'F',cap,0,base,a);T_,wt=text(f,'T',cap,wf+4.5,base,a);w=wf+4.5+wt;o=22;W_=w+2*o;half=W_/2;rise=30;k=rw/2/math.cos(math.atan(rise/half))
    b=ln(f'M0 {k+rise:.2f}L{half:.2f} {k:.2f}L{W_:.2f} {k+rise:.2f}',r,rw)
    x1,x2=8,W_-8; top=k+rise+9
    b+=ln(f'M{x1} {top:.2f}V100M{x2:.2f} {top:.2f}V100',wall,rw)
    if floor: b+=ln(f'M{x1+9} {100-rw/2}H{x2-9:.2f}',wall,rw)
    return g(1.6,0,1,b+g(o,0,1,F_+T_)),W_+3.2
def hlogo(a,r,wall,floor=False):
    f1=font('mont',wght=560);f2=font('mont',wght=430);m,W_=hmark(f1,a,r,wall,floor);x=W_+24
    t,w=text(f1,'FIRST-TIME',51,x,51,a,track=.6);h,_=text(f2,'HOMEBUYERS',32,x,100,a,width=w);return doc(x+w+.5,100.4,m+t+h)
def hicon(wall,floor=False):
    m,W_=hmark(font('mont',wght=600),W,R,wall,floor,rw=5.6);s=.62;return doc(100,100,g((100-W_*s)/2,18,s,m),N)
o6={}
for n,l,d,fl in (('4',R,R,False),('5',N,W,False),('6',R,R,True)): o6[n]=hlogo(N,R,l,fl);o6[n+'-w']=hlogo(W,R,d,fl);o6[n+'-i']=hicon(d,fl)
for k,v in o6.items(): open(k+'.svg','w').write(v)
S=Image.new('RGB',(1500,600),'#fff')
def paste(k,x,y,w,bg):
    im=Image.open(io.BytesIO(cairosvg.svg2png(bytestring=o6[k].encode(),output_width=w))).convert('RGBA');b=Image.new('RGBA',(w+60,im.height+60),bg);b.alpha_composite(im,(30,30));S.paste(b.convert('RGB'),(x,y))
for i,n in enumerate('456'): y=i*195;paste(n,0,y,560,'#fff');paste(n+'-w',640,y,520,N);paste(n+'-i',1240,y,130,'#fff')
S.save('/tmp/logo6.png')
