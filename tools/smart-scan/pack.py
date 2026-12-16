import numpy as np
from pathlib import Path
from math import *
objs=[]
def box(x,y,z,w,h,d,r,col,part=0,rot=0,idx=-1,k=0):
 A=[];B=[];I=[];r=min(w/2,h/2,r);e=min(.035,r*.75,d*.45)
 n=5 if r<.1 else 10
 for s in [-1,1]:
  for j in range(4):
   a=(3-j if s<0 else j)*pi/6
   for m in range(4):
    for l in range(n+1):
     t=(m+l/n)*pi/2;u=cos(t);v=sin(t)
     R=r-e+e*cos(a)
     X=copysign(w/2-r,cos((m+.5)*pi/2))+u*R;Y=copysign(h/2-r,sin((m+.5)*pi/2))+v*R
     ax=X*cos(rot)-Y*sin(rot)+x;ay=Y*cos(rot)+X*sin(rot)+y;az=z+s*(d/2-e+e*sin(a))
     nx=cos(t+rot)*cos(a);ny=sin(t+rot)*cos(a);nz=s*sin(a)
     A.append([ax,az,-ay] if part in (0,5) else [ax,ay,az]);B.append([nx,nz,-ny] if part in (0,5) else [nx,ny,nz])
 L=4*(n+1)
 for i in range(7*L):
  b=i+1 if (i+1)%L else i+1-L;I.extend([i,b,i+L,b,b+L,i+L])
 for i in range(1,L-1):I.extend([0,i+1,i,7*L,7*L+i,7*L+i+1])
 objs.append((dict(part=part,base=[q/255 for q in bytes.fromhex(col)],idx=idx,k=k),np.array(A,'f'),np.array(B,'f'),np.array(I,'I')))
box(0,0,0,30,30,.01,1,'ffffff',5)
metal='bfc1c6'
box(0,0,.066,5.94,3.83,.076,.212,'868893',k=1)
box(0,0,.111,6,3.90,.109,.218,metal,k=2)
box(0,0,.165,5.985,3.885,.007,.21,'dadce0',k=3)
box(0,.558,.167,5.216,2.087,.015,.082,'15161b',k=4)
from PIL import Image,ImageFont,ImageDraw
font=ImageFont.truetype('DejaVuSans.ttf',14)
A=[];I=[]
def legend(x,y,txt):
 if not txt:return
 im=Image.new('L',(84,22));ImageDraw.Draw(im).text((42,11),txt,fill=255,font=font,anchor='mm')
 scale=.009 if len(txt)==1 else .0067
 for j,row in enumerate(np.array(im)>86):
  for l,r in np.where(np.diff(np.r_[False,row,False]))[0].reshape(-1,2):
   off=len(A);I.extend([off,off+1,off+2,off+2,off+3,off])
   for u,v in [(l,j),(r,j),(r,j+1),(l,j+1)]:A.append([x+(u-42)*scale,.212,-y+(v-11)*scale])
for j,(widths,letters) in enumerate([
 ([1.5]+[1]*12+[1.5],['esc']+['F'+str(i+1) for i in range(12)]+['◉']),
 ([1]*13+[2],list('§1234567890-=')+['delete']),
 ([1.5]+[1]*12+[1.5],['tab']+list('AZERTYUIOP[]')+['↵']),
 ([1.8]+[1]*11+[2.2],['caps']+list('QSDFGHJKLM%')+['enter']),
 ([2.2]+[1]*10+[2.8],['shift']+list('WXCVBN,;:!')+['shift']),
 ([1,1,1,1.3,6.1,1.3,1.1,1.1,1.1],['fn','ctrl','alt','◇','','alt','←','↕','→'])]):
 x=-2.565
 for v,txt in zip(widths,letters):
  X=x+.171*v;x+=v*.342;Y=1.433-.345*j
  box(X,Y,.19,v*.342-.031,.302,.042,.044,'202128',idx=X,k=5)
  legend(X,Y,txt)
objs.append((dict(part=0,base=[.87,.88,.92],idx=-1,k=6),np.array(A,'f'),np.array([[0,1,0]]*len(A),'f'),np.array(I,'I')))
box(0,-1.167,.17,2.62,1.207,.007,.088,'777981',k=4)
box(0,-1.167,.174,2.594,1.18,.006,.078,'b8bbc0',k=7)
box(0,1.846,.202,4.78,.197,.121,.04,'17191c',k=4)
for x in [-2.64,2.64]:
 box(x,1.824,.203,.488,.229,.122,.04,metal,k=1)
 box(x,-1.48,.027,.378,.42,.045,.18,'313438',k=4)
box(0,1.92,-.044,6,3.84,.086,.165,metal,1,k=1)
box(0,1.92,0,5.97,3.807,.024,.15,'101114',1,k=4)
box(0,1.945,.013,5.828,3.565,.007,.094,'0c1a32',2)
for r,z,c in [(.036,.015,'070708'),(.021,.019,'283449'),(.013,.023,'10161f')]:box(0,3.769,z,2*r,2*r,.005,r,c,1,k=4)
for i,c in enumerate('2887ed eb596e 09aa94 8052d7 f39c28 4b64d8 139fcc f06b40 25b57b 925deb 15aaa9 f3a228 4978ed e45c88 566a92'.split()):
 X=(i%5-2)*1.055;Y=2.98-i//5*1.04
 for j in range(3):box(X,Y,.036+j*.035,.739,.739,.033,.17,['345479','91c4df',c][j],3,0,i,j)
 def g(x,y,w,h,a=0,k=3,C='f6fcff',r=.035):
  box(X+x,Y+y,.15+.034*(k-3),w,h,.044,r,C,3,a,i,k)
 def dot(x,y,d,k=3,C='ffffff'):g(x,y,d,d,0,k,C,d/2)
 if i==0:
  g(-.109,.115,.23,.118);g(0,-.025,.46,.272,0,4,'c5efff')
 if i==1:
  for j,h in enumerate([.17,.31,.44,.28,.13]):g((j-2)*.091,0,.055,h,0,3+j)
 if i==2:
  g(0,.028,.45,.322,0,3,'ffffff',.12);g(-.092,-.109,.086,.14,-.38)
  for j in range(3):dot((j-1)*.105,.03,.048,4,'0a9989')
 if i==3:
  for j in range(6):g(.128*cos(j*pi/3),.128*sin(j*pi/3),.167,.088,j*pi/3,3,'ffffff',.044)
 if i==4:
  g(0,0,.355,.44)
  for j in range(3):g(-.012,.094-j*.09,.219-.05*(j==2),.034,0,4,'ea9a30')
 if i==5:
  g(0,0,.46,.325)
  for s in [-1,1]:g(s*.099,.057,.255,.033,s*.59,4,c)
 if i==6:
  dot(-.045,.045,.346);dot(-.045,.045,.229,4,c);g(.146,-.146,.212,.077,-.785)
 if i==7:
  for j in range(3):g((j-1)*.144,-.164+.071*j,.102,.127+.142*j,0,3+j)
 if i==8:
  g(-.109,-.055,.199,.084,-.81);g(.07,.013,.387,.085,.89)
 if i==9:
  g(0,0,.47,.303);g(0,.151,.185,.092);dot(0,0,.247,4,c);dot(0,0,.141,5)
 if i==10:
  for j in range(3):g(0,-.06+j*.075,.387,.229,0,3+j,['8ddadf','c3f4f3','ffffff'][j])
 if i==11:
  dot(0,0,.269)
  for j in range(8):g(.207*cos(j*pi/4),.207*sin(j*pi/4),.076,.042,j*pi/4)
 if i==12:
  for j in range(4):g((j%2-.5)*.216,(j//2-.5)*.216,.178,.178,0,3+j)
 if i==13:
  for s in [-1,1]:dot(.13*s,-.122,.156);g(.13*s+.054,.024,.048,.3)
  g(.05,.155,.31,.08,.105)
 if i==14:
  for j in range(3):g(0,.135-j*.135,.442,.048);dot([-.092,.098,-.04][j],.135-j*.135,.113,4)
