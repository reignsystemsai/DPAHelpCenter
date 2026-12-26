import mk,io,cairosvg
from mk import *
def rd(d,c,w): return ln(d,c,w,'butt','round')
def house(a,r,bg):  # wall and roof are one line; its left wall is the F. The T is an open doorway.
    return ln('M7.5 98V41L50 6L92.5 41V98',a,7.4)+ln('M7.5 63H33',a,7.4)+ln('M41 46H84',r,4.6)+ln('M41 54.5H56V98M84 54.5H69V98',r,4.6)
def tracks2(a,r,bg):  # three lines, chamfered corner, red runs through the middle
    w=5.4;o='';s=9
    for i,c in enumerate((a,r,a)):
        d=i*s;o+=ln(f'M{3+d} 98V{19+d*.42:.2f}L{19+d*.42:.2f} {3+d}H47',c,w)
    o+=ln('M21 50H44',a,w)+ln('M21 59H44',r,w) if 0 else ln('M23.7 54H44',a,w)
    return o+ln('M54 3H98',a,w)+ln('M54 12H98M76 12V98',r,w)+ln('M54 21H67V98M98 21H85V98',a,w)
def tube(a,r,bg):  # one continuous line writes F and T, with a red line running inside it
    d='M12 98V30Q12 12 30 12H98M70 12V98';arm='M12 55H46'
    return ln(d,a,19)+ln(arm,a,19)+ln('M12 98V30Q12 12 30 12H98M70 12V98M12 55H46',bg,8.5)+ln('M12 98V30Q12 12 30 12H98M70 12V98M12 55H46',r,3.2)
def ribbon(a,r,bg):  # folded F, three-line T with its own roof-cut bar
    w=5.4
    return f'<path fill="{a}" d="M2 98V20L20 2H52L36 20H22V41H46L30 59H22V98Z"/>'+f'<path fill="{r}" d="M61 2H98V7.4H56.2ZM52.2 11H98V16.4H47.4Z"/>'+ln('M66.7 16V98M75.7 16V98M84.7 16V98',r,w)
def dawn(a,r,bg):  # solid at the top, breaking into lines toward the ground
    F='M2 2H47V22H24V38H42V56H24V98H2Z';T='M53 2H98V22H86.5V98H64.5V22H53Z'
    o=f'<path fill="{a}" d="{F}{T}"/>'
    for i,(y,h) in enumerate([(60,2),(67.6,2.8),(75.4,3.7),(83.4,4.7),(91.6,6.4)]): o+=f'<rect y="{y}" width="100" height="{h}" fill="{bg}"/>'
    return o+f'<path fill="{r}" d="M64.5 22H86.5V24H64.5Z" opacity="0"/>'
def skyline(a,r,bg):  # roof line over a line-drawn FT
    return ln('M3 40L50 5L97 40',r,5.4)+ln('M14 98V46H45M14 70H38',a,5.4)+ln('M23 98V55H45',a,5.4) +ln('M53 46H88M53 55H66V98M88 55H75V98',a,5.4)
A8=mk.A8;A6=font('arch',wght=700,wdth=125);A9=font('arch',wght=900,wdth=125);L8=mk.L8;L6=font('lex',wght=600);S8=mk.S8;S6=font('sora',wght=700);U7=mk.U8;U6=font('unb',wght=600);AN=font('arch',wght=800,wdth=112)
RED=(N,R,W,R);RD=(W,R,N,W)
SET=[('1',tube,A8,A6,{}),('2',ribbon,S8,S6,dict(cap=38,cap2=24)),('3',house,A8,A6,{}),('4',tracks2,A8,A6,{}),('5',skyline,L8,L6,dict(cap=38,cap2=24))]
out={}
def lock2(m,f1,f2,c,cap=36,cap2=22): return lock(m,f1,f2,c,cap=cap,cap2=cap2,gap=20)
for n,m,f1,f2,kw in SET:
    light=(N,R,W,R) if n in '1345' else (N,R,W,N)
    out[n]=doc(*lock2(m,f1,f2,light,**kw));out[n+'-w']=doc(*lock2(m,f1,f2,RD,**kw));out[n+'-i']=doc(100,100,g(19,19,.62,m(W,R,N)),N)
if __name__=='__main__':
    for k,v in out.items(): open(k+'.svg','w').write(v)
    S=Image.new('RGB',(1700,1300),'#fff')
    def paste(k,x,y,w,bg):
        im=Image.open(io.BytesIO(cairosvg.svg2png(bytestring=out[k].encode(),output_width=w))).convert('RGBA');b=Image.new('RGBA',(w+60,im.height+60),bg);b.alpha_composite(im,(30,30));S.paste(b.convert('RGB'),(x,y))
    for i,(n,*_) in enumerate(SET): y=i*214;paste(n,0,y,560,'#fff');paste(n+'-w',640,y,520,N);paste(n+'-i',1240,y+10,130,'#fff');paste(n,1420,y+30,200,'#fff')
    S.save('/tmp/logo2.png')
