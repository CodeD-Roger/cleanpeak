#version 300 es
precision highp float;
uniform float part,film;
uniform vec3 base;
in vec3 P,N,U;
in vec3 centers;uniform float phase;
out vec4 outC;
float sq(float x){return x*x;}
float band(float x,float w){return exp(-sq(x/w));}
float pill(vec2 p,float span,float r){p.x=max(abs(p.x)-span,0.);return length(p)-r;}
void main(){
 if(part==99.){
 float shadow=.73*band(P.x,1.66)*band(P.y+1.89,.16);
 shadow*=1.-smoothstep(2.9,3.55,abs(P.x)); // CleanPeak: soft fade before the canvas edge (was a hard cut)
 if(film<.5){outC=vec4(.103,.024,.22,shadow);return;}
 vec3 sky=mix(vec3(.416,.236,.628),vec3(.56,.53,.9),smoothstep(-2.,3.,P.x));
 sky=mix(sky,vec3(.973,.531,.652),exp(-sq((P.x-.5)/3.08)-sq((P.y+.48)/2.64)));
 outC=vec4(mix(sky,vec3(.103,.024,.22),shadow),1);return;
 }
 vec3 n=normalize(N);vec3 c=base;
 float h=dot(n,normalize(vec3(-.5,.83,.47)));
 float edge=1.-n.z;
 float spec=pow(max(0.,dot(n,normalize(vec3(-.29,.49,.82)))),26.);
 float row=clamp(floor((1.29-P.y)/.9),0.,2.);
 float x=centers[int(row)];
 vec2 q=P.xy-vec2(0.,.84-.9*row);
 float rail=pill(q,1.45,.164);
 vec2 d=q-vec2(x,0.);
 float shadow=band(length(d+vec2(-.045,.132)),.36);
 float t=phase*3.-row;
 float activeScan=smoothstep(.0,.11,t)*(1.-smoothstep(.88,1.,t));
 float pulse=mix(-1.51,1.51,clamp(t,0.,1.));
 float glow=activeScan*band(q.x-pulse,.207);
 float success=smoothstep(1.86,2.,phase);
 if(part==1.){
 c=mix(vec3(.57,.33,.79),vec3(.83,.635,1.),.49+.2*P.y-.064*P.x);
 c+=.046*band(P.y,1.2);
 c+=.216*(h-.467)+.237*band(n.z-.82,.13)+.341*spec-.136*edge;
 c+=.175*band(n.z-.34,.08);
 c+=.205*band(rail-.016,.014)-.199*band(rail,.022);
 c-=.094*band(rail,.127);
 // Fine scale, recessed markings
 vec2 tick=vec2(q.x-.273*clamp(floor(q.x/.273+.5),-5.,5.),q.y-.365);
 float groove=pill(tick.yx,.045,.013);
 c+=.23*band(groove-.01,.009)-.375*(1.-smoothstep(-.008,.006,groove));
 c+=vec3(.217,.116,.28)*glow*band(q.y,.26);
 c*=1.-.65*shadow;
 }else if(part==2.){
 c=mix(vec3(.158,.047,.293),vec3(.36,.195,.51),.52-2.9*q.y);
 c+=.123*h+.105*edge;
 c*=1.-.7*shadow;
 float r=length(vec2(max(0.,-q.x-1.465),q.y));
 float trail=(1.-smoothstep(x-.01,x+.02,q.x));
 c+=trail*(vec3(.64,.437,.72)*band(r,.029)+vec3(.325,.081,.47)*band(r,.085));
 c+=activeScan*vec3(.19,.109,.32)*band(q.y,.052);
 c+=glow*(vec3(.52,.362,.747)+vec3(.67,.9,.82)*band(q.y,.047));
 }else if(part==3.){
 float a=atan(U.y,U.x);
 float brush=sin(length(U.xy)*524.)*.014;
 float sun=.073*cos(a*3.+1.3)+.042*sin(6.*a+.4)+brush;
 c=vec3(.88,.748,.746)+sun+.243*U.y+.033*U.x;
 c=mix(vec3(.55,.344,.465)+.34*h,c,smoothstep(.17,.95,n.z));
 c+=.269*spec+.175*band(length(U.xy)-.285,.013);
 c-=.24*band(length(U.xy-vec2(.132,.12)),.063);
 c+=.13*glow;
 }else{
 c=mix(vec3(.31,.061,.55),vec3(.115,1.,.716),success);
 c+=.253*h+.49*spec-.107*edge;
 }
 outC=vec4(c,1);
}
