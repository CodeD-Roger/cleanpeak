#version 300 es
precision highp float;
uniform vec3 base;uniform float phase,part,idx,k;
in vec3 N,P,U;in float wave,lit,rise;
out vec4 outC;
void main(){
 vec3 n=normalize(N);vec3 col=base;
 float d=wave-U.x;
 float spec=pow(max(0.,dot(n,normalize(vec3(-.44,.55,.72)))),15.);
 float edge=pow(1.-abs(n.z),3.);
 col*=.73+.27*dot(n,normalize(vec3(-.32,.68,.67)));
 col+=.28*spec+.13*edge;
 if(part==5.){
 vec2 v=abs(P.xz-vec2(.07,-.04))-vec2(2.73,1.68);float l=length(max(v,0.));
 col=mix(vec3(.985,.988,1),vec3(.914,.928,.95),smoothstep(1.,9.,length(P.xz)));
 col-=.19*exp(-2.35*l)+.53*exp(-15.*max(0.,l-.168));}
 if(part==0.||part==1.){
 float x=P.x;
 float g=fract(52.982*fract(dot(U.xz,vec2(36.383,8.212))));
 float b=.94+.085*cos(1.38*x+.44*P.z)+.065*sin(x*.93-1.);
 float y=clamp((P.y-.058)/.11,0.,1.);
 float graze=.41+.28*y+.16*cos(x*3.7)+.27*exp(-pow(abs(x+1.24)*3.1,2.))+.4*exp(-pow(abs(x-2.67)*7.,2.));
 float top=smoothstep(.57,.98,n.y);
 float rim=.33*exp(-pow(abs(n.z-.82)*9.,2.));
 col=base*mix(graze,b,top)+rim+.008*(g-.5);
 if(k==2.&&P.z>1.91){
 float notch=(1.-smoothstep(.548,.653,abs(x)))*smoothstep(.36,.79,y);
 col=mix(col,vec3(.21,.22,.24)+.19*(1.-y),notch);
 }
 if(k==3.||k==7.){
 col=base*b+.008*(g-.5);
 col*=.66+.34*smoothstep(-1.85,-.62,P.z);
 col*=.48+.52*smoothstep(.004,.19,phase);
 if(abs(x)>2.66&&abs(x)<2.842&&P.z<.43&&P.z> -1.54){
 float holes=length(fract(P.xz*53.)-.5);
 col*=.88-.29*(1.-smoothstep(.12,.38,holes));
 }
 }
 if(k==4.)col=base*(.76+.16*n.y+.13*cos(x*2.))+.03*rim;
 if(k==5.)col=base*(.35+.68*top)+.026*cos(2.*x)+.125*rim+.005*(g-.5);
 if(k==6.)col=base*.9;
 if(part==1.&&k==1.)col=base*(.91+.1*sin(x+.51*P.z)+.055*cos(P.z*1.6))+.008*(g-.5)+.1*rim;
 }
 if(part==2.||part==3.){
 if(part==2.){
 col=vec3(.034,.071,.139)+vec3(.021,.08,.113)*smoothstep(.1,3.8,U.y)+.043*exp(-pow(abs(U.x+.72*U.y+1.)*.71,2.));
 vec2 u=mod(U.xy-vec2(0,1.94)+vec2(.5275,.52),vec2(1.055,1.04))-vec2(.5275,.52);
 float r=length(max(abs(u)-.208,0.));
 float sh=exp(-pow(abs((wave-U.x+u.x)*1.95),2.));
 sh*=step(abs(U.x-u.x),2.2)*step(abs(U.y-u.y-1.94),1.1)*(1.-smoothstep(.85,.89,phase));
 float sd=length(max(abs(u+vec2(-.045,.098)*sh)-.222,0.));
 col*=1.-.60*sh*(1.-smoothstep(.115,.286,sd));
 col+=vec3(.039,.042,.044)*(1.-smoothstep(-1.6,-1.19,U.x-.52*U.y))*smoothstep(1.13,3.8,U.y);
 col+=vec3(.02,.049,.067)*exp(-r*4.)*(1.-smoothstep(2.43,2.68,abs(U.x)));
 }else{
 float y=mod(U.y-1.94+.52,1.04)-.52;
 col+=base*.29*y+.13*spec+.045;
 vec3 dim=vec3(.106,.177,.24)+.23*vec3(dot(col,vec3(.3,.55,.15)));
 col=mix(dim,col,smoothstep(-.07,.1,d));
 col+=rise*.076; if(k<2.)col+=rise*vec3(.04,.19,.19);
 }
 col+=lit*vec3(.21,.91,.77)*(.51*exp(-abs(d)*10.)+.89*exp(-abs(d)*94.));
 col+=lit*vec3(.74,1.,1.)*(1.-smoothstep(.006,.018,abs(d)));
 col*=.12+.88*smoothstep(.099,.238,phase);
 }
 outC=vec4(col,1);
}
