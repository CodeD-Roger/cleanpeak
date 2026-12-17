#version 300 es
precision highp float;
layout(location=0) in vec3 a;layout(location=1) in vec3 b;
uniform vec4 cam;uniform float phase,part,idx,k;
out vec3 N,P,U;out float wave,lit,rise;
mat2 turn(float t){return mat2(cos(t),sin(t),-sin(t),cos(t));}
vec3 view(vec3 p){p.xz=turn(cam.x)*p.xz;p.yz=turn(cam.y)*p.yz;return p;}
void main(){
 float t=phase,op=smoothstep(.02,.23,t);
 wave=mix(-3.,3.,clamp((t-.225)/.665,0.,1.));
 lit=smoothstep(.224,.257,t)*(1.-smoothstep(.85,.89,t));
 P=a;U=a;vec3 n=b;rise=0.;
 if(part==3.){
 vec2 center=vec2((mod(idx,5.)-2.)*1.055,2.98-floor(idx/5.)*1.04);
 float q=wave-center.x-.13*(1.-floor(idx/5.));
 float f=smoothstep(-.74,.07,q)*(1.-smoothstep(.15,1.02,q))*(1.-smoothstep(.89,.97,t));
 rise=f;P.xy-=center;
 float h=sin(q*6.+k*1.7)*f;
 if(k>=3.){
 if(idx==3.||idx==11.)P.xy=turn(1.047*smoothstep(-.68,.74,q))*P.xy;
 else if(idx==1.||idx==7.)P.y*=1.+.35*h;
 else if(idx==14.&&k==4.)P.x+=.09*f*sin(q*6.+a.y*24.);
 else if(idx==6.)P.xy+=.082*f*vec2(cos(q*6.),sin(q*6.));
 else if(idx==5.||idx==0.)P.y+=.084*f*(k-3.);
 else if(idx==10.||idx==12.)P.xy*=1.+f*.32;
 else P.y+=.052*h;
 }
 P.z+=f*(.132+min(k,3.)*.147+.024*(k-3.));
 P.xz=turn(-.26*f)*P.xz;n.xz=turn(-.26*f)*n.xz;
 P.xy+=center;P.z=.021+(P.z-.021)*op;
 }
 N=n;
 // Projection frontale des éléments 3D dans la dalle du portable.
 gl_Position=vec4(P.x/2.89,(P.y-1.94)/1.77,-P.z*.35,1.-P.z*.063);
}
