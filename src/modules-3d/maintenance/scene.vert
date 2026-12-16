#version 300 es
precision highp float;
layout(location=0) in vec3 a;
layout(location=1) in vec3 b;
uniform float phase,part,kind;
out vec3 P,N,U;
out vec3 centers;
void main(){
 P=a;U=a;N=b;
 float t=phase-1.;
 centers=mix(vec3(-.59,.806,-.265),vec3(.764,.083,.506),
 smoothstep(vec3(.015,.178,.33),vec3(.515,.67,.842),vec3(t)));
 if(part==99.){gl_Position=vec4(P.xy*.41,.98,1.);return;}
 if(part==3.||part==4.)P.xy+=vec2(centers[int(kind)],.84-.9*kind);
 gl_Position=vec4(P.xy*.422,-P.z*.7,1.);
}
