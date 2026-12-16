#version 300 es
precision highp float;
uniform vec3 base;
uniform float part,kind,film;
in vec3 N,P,U;
in float lift,lineY,light,opening;
out vec4 outC;
float sq(float a){return a*a;}
void main(){
 vec3 n=normalize(N);
 if(part==99.){
 float shadow=.63*exp(-sq(P.x/1.49)-sq((P.y+2.123)/.137));
 shadow*=1.-smoothstep(2.9,3.55,abs(P.x)); // CleanPeak: soft fade before the canvas edge (was a hard cut)
 if(film<.5){outC=vec4(.103,.024,.22,shadow);return;}
 vec3 sky=mix(vec3(.416,.236,.628),vec3(.56,.53,.9),smoothstep(-2.,3.,P.x));
 sky=mix(sky,vec3(.973,.531,.652),exp(-sq((P.x-.5)/3.08)-sq((P.y+.48)/2.64)));
 outC=vec4(mix(sky,vec3(.103,.024,.22),shadow),1);return;
 }
 vec3 l=normalize(vec3(-.5,.79,.69));
 float dif=max(0.,dot(n,l));
 float rim=pow(1.-abs(n.z),2.);
 float spec=pow(max(0.,dot(n,normalize(vec3(-.27,.42,.851)))),19.);
 float noise=fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))-.5;
 vec3 c=base*(.68+.415*dif)+rim*.12+spec*.18;
 if(part<4.){
 float v=clamp((U.y+1.89)/2.22,0.,1.);
 c=base*(.27+.83*v+.37*dif)+.14*rim+.287*spec;
 c+=vec3(.07,.1,.146)*smoothstep(.7,1.,v);
 if(part<2.)c*=.43+.58*smoothstep(-.05,1.89,U.y);
 if(part==2.)c*=.68+.32*smoothstep(.0,.35,U.y+.59+.642*abs(U.x));
 if(part==3.)c+=.073*exp(-sq(U.x/1.0));
 c+=.048*noise;
 }else{
 if(kind==1.)c+=.026*noise;
 if(kind==2.)c+=vec3(.32,.18,.036)*(.85-U.y);
 if(kind==3.){
 float h=dot(n,normalize(vec3(.73,.41,.42)));
 c=vec3(.16,.145,.16)+.68*base*abs(n.y)+.41*pow(abs(n.z),8.)+.77*exp(-sq((h-.6)/.14))+.64*exp(-sq((h+.26)/.095));
 }
 if(part==10.&&kind==1.){
 vec2 v=mat2(.96,.28,-.28,.96)*(U.xy-vec2(-.73,.585+.135*opening));
 c*=1.-.3*exp(-sq((abs(v.x)-.13)/.069))*smoothstep(-.05,.14,v.y);
 }
 c*=.713+.287*smoothstep(-1.06,.35,P.y)+.036*lift;
 float d=abs(P.y/(1.-P.z*.023)-lineY);
 c=mix(c,vec3(.025,.75,.73),.62*light*exp(-d*6.));
 c+=light*(vec3(.055,.32,.27)*exp(-d*12.)+vec3(.67,.89,.77)*(1.-smoothstep(.003,.018,d)));
 }
 outC=vec4(c,1);
}
