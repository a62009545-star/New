"""Soundtrack for brag.mp4: 25 s at 120 bpm in D major, all synthesised here."""
import numpy as np, wave, os
SR=48000; N=int(SR*25); BEAT=.5; rng=np.random.default_rng(7)
L=np.zeros(N+SR*3); R=L.copy(); SL=L.copy(); SR_=L.copy()
GROOVE=False
hz=lambda m:440*2**((m-69)/12)
def put(x,t,g=1,pan=0,send=.2):
    if GROOVE and t>=23-1e-6: return
    i=int(round(t*SR)); x=x[:len(L)-i]*g; a=np.cos((pan+1)*np.pi/4); b=np.sin((pan+1)*np.pi/4)
    L[i:i+len(x)]+=x*a; R[i:i+len(x)]+=x*b; SL[i:i+len(x)]+=x*a*send; SR_[i:i+len(x)]+=x*b*send
T=lambda d:np.arange(int(SR*d))/SR
def fade(x,a=.004,r=.02):
    n,m=int(a*SR),int(r*SR); x=x.copy(); x[:n]*=np.linspace(0,1,n); x[-m:]*=np.linspace(1,0,m); return x
def mallet(m,d=.7):
    t=T(d);f=hz(m); return fade(np.sin(2*np.pi*f*t)*np.exp(-t*6)+.28*np.sin(2*np.pi*f*3.93*t)*np.exp(-t*22)+.12*np.sin(2*np.pi*f*2*t)*np.exp(-t*10))
def bass(m,d=.42):
    t=T(d);f=hz(m); return fade(np.tanh(1.5*(np.sin(2*np.pi*f*t)+.3*np.sin(4*np.pi*f*t)))*np.exp(-t*3.2),.006,.04)
def kick():
    t=T(.28); return fade(np.sin(2*np.pi*(48*t+3.2*(1-np.exp(-t*34))))*np.exp(-t*13),.001)
def noise(d,lo,hi):
    n=int(SR*d); F=np.fft.rfft(rng.standard_normal(n)); f=np.fft.rfftfreq(n,1/SR); F*=1/(1+(lo/np.maximum(f,1))**4)/(1+(f/hi)**4); x=np.fft.irfft(F,n); return x/np.abs(x).max()
def clap(): x=noise(.16,900,4200); return fade(x*np.exp(-T(.16)*26),.002)
def shake(): x=noise(.06,5000,10500); return fade(x*np.exp(-T(.06)*60),.004)
def pad(ms,d):
    t=T(d); x=sum(np.sin(2*np.pi*hz(m)*t*(1+k*.0016))/(1+.4*i) for i,m in enumerate(ms) for k in(-1,1)); return fade(x/len(ms),.25,.4)
def chirp(m,d=.11):
    t=T(d);f=hz(m)*(1+.22*np.sin(np.pi*t/d)); return fade(np.sin(2*np.pi*np.cumsum(f)/SR)*np.sin(np.pi*t/d)**.8)
def whoosh(d=.32): x=noise(d,350,2600); t=T(d); return fade(x*np.sin(np.pi*t/d)**2,.02,.05)

# Hook: a lone tune, and the bird answers.
for b,m in[(0,74),(1,78),(1.5,81),(2,78),(3,76),(4,74),(4.5,76),(5,78)]: put(mallet(m),b*BEAT,.30,-.15,.35)
for b in range(6): put(bass(38 if b<4 else 45),b*BEAT,.20)
for b in(2.5,2.75,5.5): put(chirp(93),b*BEAT,.05,.4,.6)
# Turn: the tune drops, the bookmark falls.
for b,m in[(6,73),(7,69),(8,66),(8.5,64)]: put(mallet(m,.9),b*BEAT,.30,.1,.4)
put(bass(33,.9),3,.22)
# Pile-up: one note for each save that lands.
for i,m in enumerate([62,64,66,69,71,74,76,78,81]): put(mallet(m,.4),(162+i*5)/30,.18+.012*i,-.5+i*.125,.25)
for b in range(10,15): put(kick(),b*BEAT,.34); put(shake(),(b+.5)*BEAT,.05,.3)
# Groove from the reveal to the end of the demo (stops at the outro cut, 23 s).
GROOVE=True
CH=[(38,[62,66,69,73]),(43,[59,62,66,71]),(40,[59,64,67,71]),(45,[61,64,69,71])]
RIFF=[(0,3),(.75,2),(1.5,1),(2,3),(2.75,0),(3.5,2)]
for bar in range(8):
    s=15+bar*4; root,ch=CH[bar%4]; g=1 if bar else .9
    put(pad(ch,2.2),s*BEAT,.085*g,0,.4)
    for o in(0,1.5,2,3.5): put(bass(root+(12 if o==1.5 else 0)),(s+o)*BEAT,.25*g)
    for o,k in RIFF: put(mallet(ch[k]+12,.5),(s+o)*BEAT,.15*g,-.3+.2*k,.3)
    for o in range(4):
        put(kick(),(s+o)*BEAT,.42*g); put(shake(),(s+o+.5)*BEAT,.06,.35)
        if o%2: put(clap(),(s+o)*BEAT,.12*g,-.05,.3)
GROOVE=False
# Outro, on the cut at beat 46.
for i,m in enumerate([62,66,69,74,78]): put(mallet(m,2.2),23+i*.0625,.24,-.4+i*.2,.5)
put(pad([50,57,62,66,69],2.0),23,.17,0,.5); put(bass(38,1.6),23,.32)
for b in(47.5,47.75): put(chirp(93),b*BEAT,.045,.4,.6)
put(mallet(86,1.2),24,.12,.2,.6)
# Effects, in key and low in the mix.
for f in(90,150,225,300,690): put(whoosh(),f/30-.10,.05,0,.3)
for f in(318,345,435,465,480): put(mallet(86 if f!=318 else 81,.14),f/30,.10,.15,.2)
for i,m in enumerate([74,78,81,86]): put(mallet(m,.3),13+.07*i+.05,.09,-.3+.2*i,.4)
for i,m in enumerate([69,74,78,81]): put(mallet(m,.35),(525+i*15)/30+.05,.12,-.3+.2*i,.4)
for i,m in enumerate([74,76,78,81]): put(mallet(m,.35),(601+i*15)/30+.05,.13,-.3+.2*i,.4)

n=int(SR*1.3); env=np.exp(-np.arange(n)/SR*4.6)
def wet(x):
    ir=noise(1.3,250,5200)*env; ir/=np.sqrt((ir**2).sum()); m=len(x)+n; return np.fft.irfft(np.fft.rfft(x,m)*np.fft.rfft(ir,m),m)[:len(x)]
mix=np.stack([L+.5*wet(SL),R+.5*wet(SR_)])[:,:N]
e=int(.5*SR); mix[:,-e:]*=np.cos(np.linspace(0,np.pi/2,e))**2
mix=np.tanh(mix/np.abs(mix).max()*1.5); mix*=.8/np.abs(mix).max()
with wave.open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'music.wav'),'wb') as w:
    w.setnchannels(2);w.setsampwidth(2);w.setframerate(SR);w.writeframes((mix.T*32767).astype('<i2').tobytes())
