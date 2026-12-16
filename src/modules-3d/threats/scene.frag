#version 300 es
precision highp float;
uniform float phase,part,kind,verdict,film;
in vec3 P,N,U;
in vec2 delta;
in float result,magnifier;
out vec4 outC;
float sq(float x){return x*x;}
float band(float x,float w){return exp(-sq(x/w));}
void main(){
 if(part==99.){
 float shadow=.76*band(P.x+.15*(1.-result),1.27)*band(P.y+2.01,.148);
 shadow*=1.-smoothstep(2.9,3.55,abs(P.x)); // CleanPeak: soft fade before the canvas edge (was a hard cut)
 if(film<.5){outC=vec4(.103,.024,.22,shadow);return;}
 vec3 sky=mix(vec3(.416,.236,.628),vec3(.56,.53,.9),smoothstep(-2.,3.,P.x));
 sky=mix(sky,vec3(.973,.531,.652),exp(-sq((P.x-.5)/3.08)-sq((P.y+.48)/2.64)));
 outC=vec4(mix(sky,vec3(.103,.024,.22),shadow),1);return;
 }
 if(kind==1.&&length(delta)>.632*magnifier)discard;
 vec3 n=normalize(N),c;
 vec3 L=normalize(vec3(-.5,.76,.61));float h=dot(n,L);
 float rim=1.-clamp(n.z,0.,1.);
 float glow=band(U.x+.72,1.22)*band(U.y-1.42,.84);
 float alpha=1.;
 if(part==1.){
  float f=clamp(.47+.25*U.y-.14*U.x+.042*tanh(-U.x*40.),0.,1.);
  c=mix(vec3(.69,.065,.199),vec3(1.,.51,.428),f)+glow*vec3(.14,.29,.198);
  vec3 end=verdict>0.?mix(vec3(.02,.53,.523),vec3(.53,1.,.813),f):mix(vec3(.58,.018,.11),vec3(1.,.24,.19),f);
  c=mix(c,end+glow*.195,result);
  c*=.77+.34*h;
  c+=vec3(.16,.13,.09)*band(U.x,.034)*smoothstep(-1.,1.85,U.y);
  c+=rim*.092+pow(max(0.,dot(n,normalize(vec3(-.23,.43,.872)))),28.)*.29;
  c*=1.-.22*band(length(U.xy-vec2(.055,-.09)),.42+.2*(1.-result));
 }else if(part<=4.){
  c=vec3(1.,.95,.872)*(.859+.206*h)-.115*rim+.148*pow(max(0.,h),12.);
 }else if(part==5.){
  float stripe=dot(n,vec3(.55,.65,.53));
  c=vec3(.31,.28,.375)+vec3(.64,.64,.61)*(.41*n.z+.68*band(stripe-.64,.27)+.56*band(stripe+.3,.23)+.22*band(n.z-.95,.12));
 }else if(part==6.){
  c=vec3(.175,.114,.29)+vec3(.27,.21,.33)*max(h,0.)+.19*band(n.z-.82,.13);
 }else{
  vec2 q=U.xy;
  float spot=exp(-sq((q.x-.216+.48*(q.y-.372))/.151)-sq((q.y-.372)/.062));
  float arc=band(length(q)-.538,.032)*smoothstep(.0,.44,-q.y);
  c=vec3(.63,.89,1.)+.3*(spot+arc);
  alpha=.095+.86*spot+.65*arc+.23*band(length(q)-.593,.051);
 }
 if(part<=2.&&kind==0.)c*=1.-.32*band(length(delta-vec2(.035,-.086))-.68*magnifier,.094)*magnifier;
 if(kind==1.)c=c*.94+.043;
 outC=vec4(c,alpha);
}
