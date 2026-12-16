#version 300 es
precision highp float;
layout(location=0) in vec3 a;
layout(location=1) in vec3 b;
uniform float phase,part;
out vec3 P,N,U;
out float slider,look;
void main(){
 P=a;U=a;N=b;
 float p=clamp(phase,0.,1.);
 look=.164*(-smoothstep(.0,.24,p)+2.*smoothstep(.28,.72,p)-smoothstep(.76,1.,p));
 slider=.745*(2.*smoothstep(1.05,1.94,phase)-1.);
 if(part==99.){gl_Position=vec4(P.xy*.41,.98,1.);return;}
 if(part==5.)P.x+=look;
 if(part==6.)P.x+=slider+.745;
 gl_Position=vec4(P.xy*.423,-P.z*.7,1.);
}
