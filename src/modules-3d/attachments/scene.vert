#version 300 es
precision highp float;
layout(location=0)in vec3 a;
layout(location=1)in vec3 b;
uniform float phase,part,kind;
out vec3 N,P,U;
out float lift,lineY,light,opening;
mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
float ease(float a,float b,float x){return smoothstep(a,b,x);}
void main(){
 P=a;U=a;N=b;
 float t=phase;
 opening=0.;lift=0.;light=0.;lineY=0.;
 if(part==99.){gl_Position=vec4(P.xy*.41,.98,1.);return;}
 if(part==1.){
 P.yz-=vec2(.24,-.58);P.yz=rot(.421)*P.yz;P.yz+=vec2(.24,-.58);N.yz=rot(.421)*N.yz;
 }
 if(part>=10.){
 if(kind==3.){
 P.xy=rot(-.285)*P.xy+vec2(-.76,.62);
 P.z+=.101;
 }
 U=P;
 float angle=part==10.?.142:-.167;
 P.xy=rot(angle)*P.xy;N.xy=rot(angle)*N.xy;
 P+=part==10.?vec3(-.618,.196,.128):vec3(.706,-.21,.49);
 // CleanPeak: the documents rise out of the envelope as the beam reaches them, then settle back.
 lift=part==10.?sin(3.14159*smoothstep(.05,.74,t)):sin(3.14159*smoothstep(.17,.9,t));
 P.y+=(part==10.?.15:.12)*lift;
 light=smoothstep(.02,.18,t)*(1.-smoothstep(.76,.97,t));
 lineY=mix(1.69,-.93,t);
 }
 P.y+=.045;
 gl_Position=vec4(P.xy*.421,-P.z*.35,1.-P.z*.023);
}
