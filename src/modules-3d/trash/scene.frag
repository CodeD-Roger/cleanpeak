#version 300 es
precision highp float;
uniform float phase,part,film;
uniform vec3 base;
in vec3 P,N;
out vec4 outC;
float sq(float x){return x*x;}
float band(float x,float w){return exp(-sq(x/w));}
void main(){
 vec3 n=normalize(N);float clean=smoothstep(1.25,1.95,phase);
 if(part==99.){
 float shadow=.68*band(P.x,1.29)*band(P.y+2.013,.16);
 shadow*=1.-smoothstep(2.9,3.55,abs(P.x)); // CleanPeak: soft fade before the canvas edge (was a hard cut)
 if(film<.5){outC=vec4(.103,.024,.22,shadow);return;}
 vec3 sky=mix(vec3(.416,.236,.628),vec3(.56,.53,.9),smoothstep(-2.,3.,P.x));
 sky=mix(sky,vec3(.973,.531,.652),exp(-sq((P.x-.5)/3.08)-sq((P.y+.48)/2.64)));
 outC=vec4(mix(sky,vec3(.103,.024,.22),shadow),1);return;
 }
 if(part>=5.&&part<=7.&&P.y<.46)discard;
 vec3 v=normalize(vec3(0,.27,1));
 float u=atan(P.x,P.z);
 float f=dot(n,v);
 vec3 c=base;float alpha=1.;
 float y=clamp((P.y+1.63)/2.8,0.,1.);
 float shine=.65*band(abs(n.x)-.85,.114)+.36*band(n.x-.53,.18)+.36*band(n.x+.42,.16);
 if(part==1.||part==2.){
 if((part==1.&&f>0.)||(part==2.&&f<=0.))discard;
 float rib=abs(fract(u*5.73)-.5);
 float side=pow(1.-abs(n.z),.56);
 c=mix(vec3(.025,.61,.493),vec3(.596,.797,.706),y);
 c+=vec3(.07,.16,.135)*band(y-.1,.108);
 c+=shine*.275+side*.155+.081*band(rib-.43,.057)-.049*band(rib-.5,.061);
 c*=.98-.19*band(y-.938,.04);
 if(part==1.)c=c*.69+vec3(.01,.054,.072);
 else {
 c-=.195*band(P.x-.025,.46)*band(P.y-.035,.4);
 c+=vec3(.05,.12,.125)*clean;
 }
 alpha=part==1.?.98:.95-.32*clean;
 }else if(part==3.||part==4.){
 c=mix(vec3(.02,.47,.39),vec3(.43,.75,.66),y);
 c+=.20*shine+.28*band(f-.37,.19)+.145*band(n.y-.87,.18)+.26*band(abs(n.x)-.79,.15);
 c+=.25*band(n.y+.57,.16)-.15*band(f-.93,.15);
 if(part==4.)c=vec3(.13,.57,.49);
 }else{
 float diff=dot(n,normalize(vec3(-.44,.78,.46)));
 c*=.779+.24*diff+.061*n.y;
 if(part==8.)c+=.07;
 else c*=.64+.39*smoothstep(.53,1.38,P.y);
 }
 float t=clamp(phase,0.,1.);
 float d=abs(P.y-mix(1.32,-1.82,t));
 float light=smoothstep(0.,.069,t)*(1.-smoothstep(.93,1.,t));
 if(part<=4.||part==8.)c+=light*(part==1.?.53:1.)*(vec3(.21,.89,.73)*exp(-d*13.)+vec3(.94,1.,.98)*band(d,.019));
 outC=vec4(c,alpha);
}
