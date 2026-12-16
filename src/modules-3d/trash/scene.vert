#version 300 es
precision highp float;
layout(location=0) in vec3 a;
layout(location=1) in vec3 b;
uniform float phase,part;
out vec3 P,N;
void main(){
 P=a;N=b;
 if(part==99.){gl_Position=vec4(a.xy*.42,.97,1.);return;}
 if(part==8.){
 P.y+=.087;
 float r=1.087+.16*(P.y+1.6);
 P.z+=sqrt(r*r-P.x*P.x)+.041;
 }
 if(part>=5.&&part<=7.){
 float t=smoothstep(.04*(part-5.),.87+.04*(part-5.),phase-1.);
 P.y-=1.98*t;
 }
 vec3 p=P;
 p.yz=mat2(.962,.273,-.273,.962)*p.yz;
 gl_Position=vec4(p.xy*.425,-p.z*.32,1.-.02*p.z);
}
