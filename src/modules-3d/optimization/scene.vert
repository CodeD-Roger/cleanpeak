#version 300 es
precision highp float;
layout(location=0) in vec3 a;
layout(location=1) in vec3 b;
uniform float phase,part;
out vec3 P,N,U;
out float thrust,travel;
mat2 turn(float t){return mat2(cos(t),sin(t),-sin(t),cos(t));}
void main(){
 P=a;U=a;N=b;
 float t=clamp(phase-1.,0.,1.);
 thrust=smoothstep(.01,.21,t)*(1.-smoothstep(.74,.97,t));
 travel=.135*smoothstep(.1,.52,t)+.227*smoothstep(.57,.806,t)-.187*smoothstep(.806,1.,t);
 if(part==99.){gl_Position=vec4(P.xy*.41,.98,1.);return;}
 if(part==6.){
 P.xz*=sqrt(thrust);
 P.y=-2.+(P.y+2.)*thrust*(.76+.167*smoothstep(.52,.72,t)+.041*sin(t*34.));
 }
 if(part==4.||part==5.)P.z+=.39;
 if(part==3.){ P.y=P.y*.84+.09;P.x*=.919;P.z+=.175; }
 if(part<=3.||part==6.){
 P.yz=turn(-.355)*P.yz;N.yz=turn(-.355)*N.yz;
 P.xy=turn(-.835)*P.xy;N.xy=turn(-.835)*N.xy;
 }
 P.xy+=vec2(.741,.671)*(travel-.065)+vec2(0.,.148);
 gl_Position=vec4(P.xy*.399,-P.z*.42,1.);
}
