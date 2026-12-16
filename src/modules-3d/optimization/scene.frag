#version 300 es
precision highp float;
uniform float part,film;
uniform vec3 base;
in vec3 P,N,U;
in float thrust,travel;uniform float phase;
out vec4 outC;
float sq(float x){return x*x;}
float band(float x,float w){return exp(-sq(x/w));}
float pill(vec2 p,float span,float r){p.x=max(abs(p.x)-span,0.);return length(p)-r;}
void main(){
 if(part==99.){
 float shadow=(.74-.65*travel)*band(P.x,1.44+travel)*band(P.y+1.815,.16);
 shadow*=1.-smoothstep(2.9,3.55,abs(P.x)); // CleanPeak: soft fade before the canvas edge (was a hard cut)
 if(film<.5){outC=vec4(.103,.024,.22,shadow);return;}
 vec3 sky=mix(vec3(.416,.236,.628),vec3(.56,.53,.9),smoothstep(-2.,3.,P.x));
 sky=mix(sky,vec3(.973,.531,.652),exp(-sq((P.x-.5)/3.08)-sq((P.y+.48)/2.64)));
 outC=vec4(mix(sky,vec3(.103,.024,.22),shadow),1);return;
 }
 vec3 n=normalize(N);vec3 c;
 vec3 light=normalize(vec3(-.69,.87,.61));
 float l=dot(n,light);
 float spec=pow(max(0.,dot(n,normalize(vec3(-.413,.537,.746)))),23.);
 float heat=smoothstep(.26,1.,phase)*(1.-smoothstep(1.81,2.,phase));
 if(part==1.){
 float u=clamp(.495+.56*l,0.,1.);
 c=mix(vec3(.64,.137,.018),vec3(1.,.444,.059),u);
 c+=vec3(.076,.21,.26)*pow(u,4.)+.19*spec;
 c+=vec3(.116,.05,.01)*band(U.y,1.);
 c*=1.-.33*band(U.y-1.583,.014);
 c+=.18*band(U.y-1.613,.017);
 c*=1.-.39*band(length(U.xy-vec2(.028,.414))-.38,.34)*smoothstep(.41,.9,U.z);
 c*=1.-.38*band(U.y+1.567,.114);
 }else if(part==2.||part==4.){
 c=vec3(.522,.47,.54)+.37*l+.21*spec+.139*band(l-.64,.134);
 if(part==2.){
 c+=.019*sin(U.y*505.);
 if(length(U.xz)<.313){
 c*=.287;
 c+=heat*vec3(1.,.404,.05)*(1.32-.55*length(U.xz));
 }else c+=heat*vec3(.37,.121,.023)*band(U.y+2.,.102);
 }
 }else if(part==3.){
 c=vec3(.87,.194,.095)+vec3(.21,.127,.105)*l+.417*spec;
 c*=.76+.24*smoothstep(.62,1.31,abs(U.x));
 }else if(part==5.){
 vec2 p=U.xy-vec2(.495,.448);
 c=vec3(.017,.109,.266)+vec3(.034,.256,.396)*band(length(p-vec2(.18,-.249)),.21);
 c+=vec3(.09,.22,.355)*band(length(p-vec2(-.18,.27)),.173);
 c+=vec3(.38,.51,.57)*band(p.x+.178-.28*p.y,.226)*band(p.y-.271+.39*p.x,.096);
 c+=vec3(.39,.55,.69)*(1.-smoothstep(.88,1.,pow(abs((p.x+.166+.28*p.y)/.155),4.)+pow(abs((p.y-.27-.3*p.x)/.093),4.)));
 float sweep=p.x-.29*p.y-mix(-.88,.88,smoothstep(.037,.909,phase));
 c+=vec3(.44,.637,.733)*(.58*band(sweep,.112)+.28*band(sweep-.14,.035));
 c*=1.-.46*smoothstep(.432,.513,length(p));
 }else{
 float f=clamp((U.y+2.94)/.94,0.,1.);
 c=mix(vec3(1.,.252,.041),vec3(1.,.84,.216),f);
 c+=vec3(.11,.29,.605)*smoothstep(.03,.81,f)*max(n.z,0.);
 }
 outC=vec4(c,1);
}
