"""UL-RED CC BY 4.0 marker/clean AMC -> anatomical joint replay fixtures.
Input is an extracted S01–S05 archive tree, not credentials or camera recordings.
These are optical motion-capture coordinates, never label them as MediaPipe detections.
"""
import argparse,gzip,hashlib,json
from pathlib import Path
parser=argparse.ArgumentParser();parser.add_argument('source',type=Path);args=parser.parse_args()
root=Path(__file__).resolve().parents[1]/'datasets/pose'
mapping={11:'LShoulder',12:'RShoulder',13:'LElbow',14:'RElbow',15:'LWrist',16:'RWrist',23:'LHip',24:'RHip',25:'LKnee',26:'RKnee',27:'LAnkle',28:'RAnkle'}
clips=[];manifest=[]
for subject in ['S01','S02','S03','S04','S05']:
 for motion,exercise in [('ArmRaise','arm_raise'),('FrontalChestPress','chest_fly'),('SidewaysBend','side_bend')]:
  for rep in [1,3]:
   member=f'{subject}/marker/clean/{motion}R{rep}{subject}.amc';p=args.source/member
   raw=[];frame={}
   for line in p.read_text().splitlines():
    t=line.split()
    if not t or t[0].startswith(':'):continue
    if t[0].isdigit():
     if frame:raw.append(frame)
     frame={}
    else:frame[t[0]]=list(map(float,t[1:4]))
   if frame:raw.append(frame)
   frames=[];last=-1
   for index,f in enumerate(raw):
    # Source marker capture: 250 Hz. Keep original time and downsample to <=30 Hz.
    time=round(index*1000/250)
    if time-last<33:continue
    last=time;points={}
    for i,name in mapping.items():
     x,y,z=f[name];points[i]=[round(x,5),round(-y,5),round(z,5)] if [x,y,z]!=[0,0,0] else None
    frames.append([time,points])
   clips.append({'id':p.stem,'frames':frames})
   manifest.append({'id':p.stem,'archive':f'https://datacat.liverpool.ac.uk/2729/{int(subject[1:])}/{subject}.zip','member':member,'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'exercise':exercise,'subject':subject,'split':'holdout' if subject=='S05' else 'calibration','protocol_repetitions':rep,'expected_returns':rep*(2 if exercise=='side_bend' else 1),'source_fps':250})
(root/'ulred-clips.json').write_text(json.dumps({'source':'https://datacat.liverpool.ac.uk/2729/','license':'CC-BY-4.0','attribution':'Nikhil Reji, Paolo Paoletti, Sebastiano Fichera, Kristiaan D’Aout (2024), University of Liverpool Rehabilitation Exercise Dataset','coordinate_system':'Optical marker clean coordinates, metres; Y inverted. Anatomical mapping only, NOT MediaPipe output. Source cleaning may interpolate gaps. No confidence/in-frame annotations supplied.','clips':manifest},ensure_ascii=False,indent=2)+'\n')
(root/'ulred-landmarks.json.gz').write_bytes(gzip.compress(json.dumps({'version':'ulred-world-1','clips':clips},separators=(',',':')).encode(),mtime=0))
print(f'{len(clips)} clips imported')
