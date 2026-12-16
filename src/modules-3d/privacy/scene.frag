#version 300 es
precision highp float;
uniform float part,film;
uniform vec3 base;
in vec3 P,N,U;
in float slider,look;
out vec4 outC;
float sq(float x){return x*x;}
float band(float x,float w){return exp(-sq(x/w));}
float pill(vec2 p,float span,float r){p.x=max(abs(p.x)-span,0.);return length(p)-r;}
void main(){
 if(part==99.){
 float shadow=.73*band(P.x,1.66)*band(P.y+1.794,.16);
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
 vec2 q=P.xy+vec2(0,.285);
 float track=pill(q,1.035,.714);
 float cover=pill(q-vec2(slider+.026,-.063),.323,.643);
 if(part==1.){
 c=mix(vec3(.952,.302,.487),vec3(.864,.257,.563),.5+.23*P.x);
 c+=vec3(.122,.19,.139)*band(track-.19,.34);
 c-=.201*band(track,.048)+.095*band(P.y-.76,.19);
 c+=.285*band(track-.039,.018);
 if(P.y>.811){
 c+=vec3(.076,.135,.079)*smoothstep(.8,1.55,P.y);
 vec2 a=P.xy-vec2(.616,1.128);
 float d=pill(a,1.071,.144);
 c-=vec3(.14,.125,.129)*(1.-smoothstep(-.018,0.,d));
 c+=.361*band(d,.013)-.088*band(d+.032,.031);
 for(int i=0;i<3;i++)c-=.276*band(length(P.xy-vec2(-1.61+.34*float(i),1.058)),.141);
 }
 c+=.32*band(P.y-.817,.012)-.094*band(P.y-.79,.016);
 c+=.25*(h-.47)+.185*band(n.z-.82,.13)+.411*spec+.072*edge;
 c-=.119*band(cover,.175);
 }else if(part==3.){
 c=mix(vec3(.29,.048,.207),vec3(.581,.186,.388),smoothstep(.03,.46,-track));
 c+=.176*h+.22*edge+.23*spec;
 c-=.26*band(length((q-vec2(.98,-.079))*vec2(1.,1.62)),.498);
 c*=1.-.49*band(cover,.13);
 }else if(part==5.){
 vec2 a=U.xy-vec2(.94,-.285);
 c=vec3(.146,.066,.329)+.18*h+.16*edge+.122*spec+vec3(.088,.047,.18)*band(length(a)-.175,.04);
 c+=.875*band(length(a-vec2(-.076,.105)),.054);
 }else{
 c=base*(.79+.285*h)+.32*spec+.11*edge;
 if(part==4.)c+=.076;
 if(part==6.){
 vec2 a=U.xy-vec2(-.745,-.285);
 c+=.12*a.y-.055*a.x+.068*band(n.z-.86,.09);
 for(int i=-1;i<=1;i++){
 vec2 g=a-vec2(.19*float(i),0);
 float d=pill(g.yx,.24,.046);
 c-=vec3(.139,.21,.17)*(1.-smoothstep(-.015,.009,d));
 c+=.128*band(d-.008,.014)-.091*band(d+.026,.018);
 }
 }
 }
 if(part==4.||part==5.)c*=1.-.33*band(cover,.082);
 outC=vec4(c,1);
}
