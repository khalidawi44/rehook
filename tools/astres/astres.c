// Rendu procédural de scènes d'astres (Miftâh) : sortie rgb24 brute sur stdout
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>
#define W 1080
#define H 1920
static float img[W*H*3];
static unsigned char out[W*H*3];
static unsigned hsh(int x,int y,int z){unsigned h=x*374761393u+y*668265263u+z*2147483647u;h=(h^(h>>13))*1274126177u;return h^(h>>16);}
static float rnd(int x,int y,int z){return (hsh(x,y,z)&0xffffff)/16777215.0f;}
static float sm(float t){return t*t*(3-2*t);}
static float vn(float x,float y,float z){int xi=floorf(x),yi=floorf(y),zi=floorf(z);float fx=sm(x-xi),fy=sm(y-yi),fz=sm(z-zi);
 float a=rnd(xi,yi,zi),b=rnd(xi+1,yi,zi),c=rnd(xi,yi+1,zi),d=rnd(xi+1,yi+1,zi),e=rnd(xi,yi,zi+1),f=rnd(xi+1,yi,zi+1),g=rnd(xi,yi+1,zi+1),h=rnd(xi+1,yi+1,zi+1);
 float x1=a+(b-a)*fx,x2=c+(d-c)*fx,x3=e+(f-e)*fx,x4=g+(h-g)*fx,y1=x1+(x2-x1)*fy,y2=x3+(x4-x3)*fy;return y1+(y2-y1)*fz;}
static float fbm(float x,float y,float z,int o){float s=0,a=.5,f=1;for(int i=0;i<o;i++){s+=a*vn(x*f,y*f,z*f);a*=.5;f*=2.03f;}return s;}
static float ridge(float x,float y,float z,int o){float s=0,a=.5,f=1;for(int i=0;i<o;i++){float n=1-fabsf(2*vn(x*f,y*f,z*f)-1);s+=a*n*n;a*=.5;f*=2.1f;}return s;}
static float MG=1;
static void add(int i,float r,float g,float b){img[i*3]+=r;img[i*3+1]+=g;img[i*3+2]+=b;}
static void stars(float t,float dens,float seed){for(int k=0;k<(int)(2600*dens);k++){int x=rnd(k,1,seed)*W,y=rnd(k,2,seed)*H;float b=powf(rnd(k,3,seed),6)*1.4f+.04f;b*=.75f+.25f*sinf(t*2+k);float c=rnd(k,4,seed);
 for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){int xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=W||yy>=H)continue;float w=(dx||dy)?.25f*b*b:b;add(yy*W+xx,w*(.8f+.2f*c),w*.85f,w*(1.1f-.2f*c));}}}
static void neb(float t,float r0,float g0,float b0,float amt,float seed){for(int y=0;y<H;y+=2)for(int x=0;x<W;x+=2){float n=fbm(x/420.f+seed,y/420.f,t*.02f,5);n=powf(fmaxf(0,n-.42f)*2.2f,2)*amt;for(int k=0;k<4;k++){int xx=x+(k&1),yy=y+(k>>1);add(yy*W+xx,n*r0,n*g0,n*b0);}}}
// sphère : centre, rayon, direction lumière, type
static void sphere(float cx,float cy,float R,float lx,float ly,float lz,int typ,float t,float cr,float cg,float cb){
 float ln=sqrtf(lx*lx+ly*ly+lz*lz);lx/=ln;ly/=ln;lz/=ln;int x0=fmaxf(0,cx-R*1.25f),x1=fminf(W-1,cx+R*1.25f),y0=fmaxf(0,cy-R*1.25f),y1=fminf(H-1,cy+R*1.25f);
 for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){float nx=(x+.5f-cx)/R,ny=(y+.5f-cy)/R,d2=nx*nx+ny*ny;int i=y*W+x;
  if(d2>1){float d=sqrtf(d2);float rim=expf(-(d-1)*(typ==2?9:16));float side=fmaxf(0,(nx*lx+ny*ly)/d*.5f+.5f);float a=rim*(typ==2?.55f:.25f)*(typ==1?side:(.25f+.75f*side));
    if(typ==2)add(i,a*.25f,a*.6f,a*1.4f);else if(typ!=3)add(i,a*cr,a*cg,a*cb);continue;}
  float nz=sqrtf(1-d2);float aa=fminf(1,(1-sqrtf(d2))*R*1.5f);
  // rotation lente autour de l'axe vertical
  float rot=t;float px=nx*cosf(rot)+nz*sinf(rot),pz=-nx*sinf(rot)+nz*cosf(rot),py=ny;
  float dif=nx*lx+ny*ly+nz*lz;float r=0,g=0,b=0;
  if(typ==1){ // lune
   float m=fbm(px*2.1f+5,py*2.1f,pz*2.1f,4);float cr2=ridge(px*7,py*7,pz*7,4);float mar=sm(fminf(1,fmaxf(0,(m-.5f)*7)));float alb=.78f-.38f*mar+.16f*cr2+.08f*fbm(px*12,py*12,pz*12,3)-.1f;
   float l=fmaxf(0,dif);l=powf(l,.8f);float term=sm(fminf(1,fmaxf(0,dif*6+.5f)));l=l*term+.012f; r=alb*l*1.05f*MG;g=alb*l*1.0f*MG;b=alb*l*.95f*MG;}
  else if(typ==2){ // planète bleue aux veines de lumière
   float v=ridge(px*3.4f+3,py*3.4f,pz*3.4f+t*.05f,6);float e=powf(fmaxf(0,v-.58f)*2.6f,3.0f)*3.2f;float base=fbm(px*4,py*4,pz*4,4)*.12f;
   float l=fmaxf(0,dif)*.55f+.04f;r=base*l*.3f+e*.15f;g=base*l*.5f+e*.55f;b=base*l*1.0f+e*1.6f;float fr=powf(1-nz,3);r+=fr*.05f;g+=fr*.18f;b+=fr*.5f;}
  else if(typ==3){ // soleil
   float n=fbm(px*5+t*.3f,py*5,pz*5-t*.2f,5);float s=.85f+.5f*n;float limb=powf(nz,.45f);r=2.2f*s*limb;g=1.45f*s*limb;b=.55f*s*limb;}
  else { // petite planète
   float n=fbm(px*3+cr*9,py*7,pz*3,4);float l=fmaxf(0,dif);l=l*sm(fminf(1,fmaxf(0,dif*5+.5f)))+.02f;float bands=.75f+.5f*n;r=cr*l*bands;g=cg*l*bands;b=cb*l*bands;}
  img[i*3]=img[i*3]*(1-aa)+r*aa;img[i*3+1]=img[i*3+1]*(1-aa)+g*aa;img[i*3+2]=img[i*3+2]*(1-aa)+b*aa;}}
static void glow(float cx,float cy,float rad,float r,float g,float b,float pw){int R=rad*6;for(int y=fmaxf(0,cy-R);y<fminf(H,cy+R);y++)for(int x=fmaxf(0,cx-R);x<fminf(W,cx+R);x++){float d=hypotf(x-cx,y-cy)/rad;float a=pw/(1+d*d*1.2f)*expf(-d*.35f);add(y*W+x,a*r,a*g,a*b);}}
typedef struct{float r,ang,sp,sz,cr,cg,cb;}Pl;
static void solar(float t,float zoom,float tilt,float cxo,float cyo,float spin){
 stars(t,1,7);neb(t,.35f,.18f,.45f,.5f,3.1f);
 float cx=W/2+cxo,cy=H*.79f+cyo,s=zoom;
 // disque de poussière et orbites
 Pl P[8]={{150,0.3,1.6,10,.75,.6,.5},{220,2.1,1.2,15,.95,.75,.45},{300,4.0,1.0,16,.35,.6,1.0},{380,1.2,.8,13,.9,.4,.25},{520,3.3,.5,38,.9,.75,.55},{660,5.1,.38,32,.95,.85,.6},{790,0.9,.28,24,.55,.85,.95},{900,2.6,.22,23,.3,.45,1.0}};
 for(int y=0;y<H;y++){float Z=(y-cy)/(s*tilt);for(int x=0;x<W;x++){float X=(x-cx)/s;float r=sqrtf(X*X+Z*Z);if(r<60||r>1100)continue;float a=atan2f(Z,X)+spin*t*120/(r+80);
   float bands=0;for(int k=0;k<8;k++){float d=(r-P[k].r)/3.0f;bands+=expf(-d*d)*.9f;}
   float dust=fbm(cosf(a)*r/90,sinf(a)*r/90,r/300,5);dust=powf(fmaxf(0,dust-.25f)*1.7f,1.5f)*expf(-r/420)*3.2f*(1-sm(fminf(1,fmaxf(0,(r-650)/420))));
   float lum=(dust+bands*.5f*expf(-r/900))*(260/(r+90));float warm=expf(-r/520);
   add(y*W+x,lum*(.95f*warm+.45f*(1-warm)),lum*(.72f*warm+.55f*(1-warm)),lum*(.45f*warm+.75f*(1-warm)));}}
 // planètes derrière le soleil
 for(int pass=0;pass<2;pass++){for(int k=0;k<8;k++){float a=P[k].ang+P[k].sp*t*.35f;float X=P[k].r*cosf(a),Z=P[k].r*sinf(a);if((Z>=0)!=pass)continue;float px=cx+X*s,py=cy+Z*s*tilt,R=P[k].sz*1.35f*s*(1+.15f*Z/1000);
    float lx=cx-px,ly=cy-py;sphere(px,py,R,lx,ly,R*1.2f,0,t*.3f,P[k].cr,P[k].cg,P[k].cb);
    if(k==5){for(int y=py-R*2.4f;y<py+R*2.4f;y++)for(int x=px-R*2.6f;x<px+R*2.6f;x++){if(x<0||y<0||x>=W||y>=H)continue;float u=(x-px)/R,v=(y-py)/(R*.32f);float rr=sqrtf(u*u+v*v);if(rr<1.35f||rr>2.4f)continue;if(v<0&&u*u+(y-py)*(y-py)/(R*R)<1)continue;float bb=(.5f+.5f*sinf(rr*22))*.55f*(1-fabsf(rr-1.85f)/.6f);add(y*W+x,bb*.9f,bb*.78f,bb*.55f);}}}
  if(pass==0){glow(cx,cy,90*s,1.7f,1.0f,.45f,1.6f);sphere(cx,cy,62*s,0,0,1,3,t,0,0,0);}}
}

static float sm4[(W/4)*(H/4)*3],tmp4[(W/4)*(H/4)*3];
static void bloom(float k){int w=W/4,h=H/4;for(int y=0;y<h;y++)for(int x=0;x<w;x++)for(int c=0;c<3;c++){float s=0;for(int dy=0;dy<4;dy++)for(int dx=0;dx<4;dx++){float v=img[((y*4+dy)*W+x*4+dx)*3+c];s+=fmaxf(0,v-.55f);}sm4[(y*w+x)*3+c]=s/16;}
 for(int it=0;it<3;it++){int R=6;for(int y=0;y<h;y++)for(int c=0;c<3;c++){float acc=0;for(int x=-R;x<w+R;x++){int a=x+R<w?x+R:w-1;if(a>=0)acc+=sm4[(y*w+a)*3+c];int b=x-R-1;if(b>=0)acc-=sm4[(y*w+b)*3+c];if(x>=0&&x<w)tmp4[(y*w+x)*3+c]=acc/(2*R+1);}}
  for(int x=0;x<w;x++)for(int c=0;c<3;c++){float acc=0;for(int y=-R;y<h+R;y++){int a=y+R<h?y+R:h-1;if(a>=0)acc+=tmp4[(a*w+x)*3+c];int b=y-R-1;if(b>=0)acc-=tmp4[(b*w+x)*3+c];if(y>=0&&y<h)sm4[(y*w+x)*3+c]=acc/(2*R+1);}}}
 for(int y=0;y<H;y++)for(int x=0;x<W;x++)for(int c=0;c<3;c++){float fx=x/4.f-.5f,fy=y/4.f-.5f;int x0=fx<0?0:(int)fx,y0=fy<0?0:(int)fy;int x1=x0+1<w?x0+1:w-1,y1=y0+1<h?y0+1:h-1;float ax=fx-x0,ay=fy-y0;if(ax<0)ax=0;if(ay<0)ay=0;
  float v=(sm4[(y0*w+x0)*3+c]*(1-ax)+sm4[(y0*w+x1)*3+c]*ax)*(1-ay)+(sm4[(y1*w+x0)*3+c]*(1-ax)+sm4[(y1*w+x1)*3+c]*ax)*ay;img[(y*W+x)*3+c]+=v*k;}}
int main(int c,char**v){int sc=atoi(v[1]),N=atoi(v[2]);float T=atof(v[3]);
 for(int f=0;f<N;f++){float t=T*f/(N>1?N-1:1),u=(float)f/(N>1?N-1:1);memset(img,0,sizeof img);
  if(sc==1){ // soleil en gros plan : le système solaire, la caméra s'approche du soleil
   solar(t,1.25f+u*.6f,.3f,0,0,.15f);}
  else if(sc==2){ // lune : de pleine à fin croissant (palme vieillie)
   stars(t,1,11);neb(t,.2f,.25f,.45f,.35f,8.2f);float a=u*2.7f; // angle de la lumière
   glow(W/2,H*.8f,250,.12f,.13f,.16f,.5f*(1-u*.7f));sphere(W/2,H*.8f,300,sinf(a)*-1,-.15f,cosf(a),1,.05f*t,0,0,0);}
  else if(sc==3){ // planète bleue : la nuit et le jour
   stars(t,1,21);neb(t,.15f,.25f,.6f,.45f,1.7f);sphere(W*.5f,H*1.12f,780,.6f,-.8f,.35f,2,.12f+t*.03f,0,0,0);}
  else if(sc==5){ // le soleil et la lune, vue rasante
   solar(t*1.5f,1.6f-u*.25f,.2f,-120,40,.25f);sphere(W*.8f,H*.62f,60,-1,.4f,.3f,1,.1f,0,0,0);}
  else if(sc==6){ // pleine lune, grande, lumineuse
   stars(t,1,31);neb(t,.18f,.22f,.4f,.35f,4.4f);MG=1.7f;glow(W/2,H*.845f,260,.45f,.46f,.5f,1.0f);sphere(W/2,H*.845f,280,.08f,-.05f,1,1,.03f*t,0,0,0);}
  else if(sc==7){ // un mois lunaire : toutes les phases
   stars(t,1,41);neb(t,.2f,.25f,.45f,.35f,2.2f);float a=-3.1f+u*6.2f;MG=1.6f;glow(W/2,H*.845f,230,.2f,.2f,.24f,.6f*(1-fabsf(a)/3.1f)+.05f);sphere(W/2,H*.845f,270,sinf(a),-.1f,cosf(a),1,.04f*t,0,0,0);}
  else if(sc==8){ // feu : grandes flammes qui montent, bas de l'image
   for(int y=0;y<H;y++)for(int x=0;x<W;x++){float hy=(float)(H-y)/H; // 0 en bas, 1 en haut
    float n=fbm(x/110.f,(y+t*520)/300.f,t*.35f,5);float n2=fbm(x/45.f+9,(y+t*800)/110.f,t*.6f,3);
    float f=n*1.05f+n2*.32f-hy*2.3f+.02f;f=fmaxf(0,f);f=powf(f*1.9f,1.8f);
    float r=f*2.2f,g=powf(f,1.7f)*1.25f,b=powf(f,3.2f)*.5f;add(y*W+x,r,g,b);}
   for(int k=0;k<160;k++){float px=rnd(k,5,3)*W,sp=200+rnd(k,6,3)*300;float py=H-fmodf(t*sp+rnd(k,7,3)*H,H*.8f);float sx=px+40*sinf(t*2+k);if(sx<1||sx>W-2||py<1||py>H-2)continue;float a=.9f*(1-(H-py)/(H*.8f));for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++)add(((int)py+dy)*W+(int)sx+dx,a*1.6f,a*.7f,a*.15f);}}
  else if(sc==4){ // chacun vogue dans une orbite : vue large, les planètes tournent
   solar(t*3,0.95f+u*.08f,.36f+u*.06f,0,-20,.4f);}
  bloom(sc==2?.6f:1.6f);
  for(int i=0;i<W*H*3;i++){float x=img[i];x=x/(1+x*.55f)*1.25f;x=powf(fmaxf(0,x),1/1.1f);out[i]=x>1?255:(unsigned char)(x*255);}
  fwrite(out,1,sizeof out,stdout);}
 return 0;}
