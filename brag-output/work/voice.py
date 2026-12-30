"""Voiceover for brag.mp4 (Kokoro, voice af_heart), one line per scene, mixed over music.wav.
Usage: python voice.py <kokoro.onnx> <voices.bin>   needs: pip install kokoro-onnx soundfile"""
import sys, os, numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
HERE=os.path.dirname(os.path.abspath(__file__)); SR=48000
# start, latest end, words
LINES=[(0.25,2.95,"Magpies are famous for hoarding shiny things."),
 (3.2,4.95,"Turns out, that's a myth."),
 (5.2,7.45,"You, on the other hand, save everything."),
 (7.7,9.95,"Meet Magpie. It puts it all away."),
 (10.3,12.9,"Paste in a caption, and hit save."),
 (13.1,14.5,"It finds what matters."),
 (14.7,16.95,"Friends coming over? Double the recipe."),
 (17.2,19.95,"Cafés, hotels and sights go on your map."),
 (20.1,22.95,"Outfits, music, books, products. All sorted."),
 (23.2,24.9,"Magpie. Save anything you see.")]
k=Kokoro(sys.argv[1],sys.argv[2])
music,_=sf.read(os.path.join(HERE,'music.wav')); vo=np.zeros(len(music))
def trim(x,sr):
    on=np.where(np.abs(x)>.012)[0]; return x[max(0,on[0]-int(.02*sr)):on[-1]+int(.07*sr)]
for start,end,text in LINES:
    speed=1.0
    while True:
        x,sr=k.create(text,voice='af_heart',speed=speed,lang='en-us'); x=trim(x,sr)
        if len(x)/sr<=end-start or speed>=1.3: break
        speed=round(speed+.04,2)
    F=np.fft.rfft(x); n=int(len(x)*SR/sr); x=np.fft.irfft(np.concatenate([F,np.zeros(n//2+1-len(F))]),n)*SR/sr
    f=int(.01*SR); x[:f]*=np.linspace(0,1,f); x[-f:]*=np.linspace(1,0,f)
    x*=.11/np.sqrt(np.mean(x[np.abs(x)>.02]**2))
    i=int(start*SR); vo[i:i+len(x)]+=x
    print(f'{start:5.2f}-{start+n/SR:5.2f} (limit {end}) speed {speed}  {text}  {k.tokenizer.phonemize(text,"en-us")}')
# Duck the music while someone is speaking, easing in and out.
talk=np.convolve(np.abs(vo)>.004,np.ones(int(.30*SR))/int(.30*SR),'same')>0.02
w=int(.18*SR); talk=np.convolve(talk.astype(float),np.hanning(w)/np.hanning(w).sum(),'same')
mix=music*(.62-.40*talk)[:,None]+(vo*1.55)[:,None]
mix=np.tanh(mix*1.05)
sf.write(os.path.join(HERE,'voice.wav'),vo*1.55,SR); sf.write(os.path.join(HERE,'mix.wav'),mix*min(1,.84/np.abs(mix).max()),SR)
