#version 300 es
precision highp float;
layout(location=0) in vec3 a;
layout(location=1) in vec3 b;
uniform float phase,part,kind,verdict;
out vec3 P,N,U;
out vec2 delta;
out float result,magnifier;
void main(){
 P=a;N=b;U=a;
 float p=clamp(phase,0.,1.);
 result=smoothstep(1.05,1.79,phase)*abs(verdict);
 magnifier=1.-smoothstep(1.,1.43,phase)*abs(verdict);
 float angle=6.2831853*(p*p*(3.-2.*p))-.61;
 vec2 center=vec2(.73*cos(angle),.64*sin(angle))*(1.-.83*sin(3.14159*p)) + vec2(.05,-.083);
 if(part==99.){gl_Position=vec4(P.xy*.41,.98,1.);return;}
 if(part==2.)P.xy*=1.-smoothstep(1.,1.37,phase)*abs(verdict);
 if(part==3.||part==4.){
  float k=smoothstep(1.31,1.85,phase);
  P.xy*=k;P.z=.55+(P.z-.43)*k;
  if((part==3.&&verdict<=0.)||(part==4.&&verdict>=0.))P.xy=vec2(0.);
 }
 if(kind==1.){P.xy=center+(P.xy-center)*1.46;P.z+=.81;}
 if(part>=5.){P.xy=P.xy*magnifier+center;P.z+=1.62;}
 delta=P.xy-center;
 P.x-=.208*(1.-result);
 gl_Position=vec4(P.xy*.424,-P.z*.35,1.);
}
