"""Re-extract full face/body + normalized image coordinates for camera replay.
Usage: python scripts/extract-frontal-video.py /path/to/videos
Install mediapipe==1.2.2 opencv-contrib-python==5.0.0.93; run pnpm prepare:pose first.
"""
import argparse,cv2,mediapipe as mp,json,gzip,hashlib
from pathlib import Path
parser=argparse.ArgumentParser();parser.add_argument('videos',type=Path);args=parser.parse_args()
root=Path(__file__).resolve().parents[1];manifest=json.loads((root/'datasets/pose/neck-clips.json').read_text());model=root/'public/mediapipe/pose_landmarker_lite.task'
assert hashlib.sha256(model.read_bytes()).hexdigest()==manifest['model_sha256']
clips=[]
for clip in manifest['clips']:
 video=args.videos/clip['file'];assert hashlib.sha256(video.read_bytes()).hexdigest()==clip['sha256']
 cap=cv2.VideoCapture(str(video));fps=cap.get(cv2.CAP_PROP_FPS);aspect=cap.get(cv2.CAP_PROP_FRAME_WIDTH)/cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
 if not cap.isOpened() or fps<=0:raise ValueError(clip['id'])
 frames=[];index=0;sample=0
 options=mp.tasks.vision.PoseLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(model)),running_mode=mp.tasks.vision.RunningMode.VIDEO,num_poses=1)
 with mp.tasks.vision.PoseLandmarker.create_from_options(options) as detector:
  while cap.grab():
   time=round(index*1000/fps);index+=1
   if time<sample:continue
   sample+=1000/15
   ok,im=cap.retrieve()
   if not ok:raise ValueError(clip['id'])
   h,w=im.shape[:2];scale=min(1,720/max(h,w));im=cv2.resize(im,(round(w*scale),round(h*scale)))
   result=detector.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.cvtColor(im,cv2.COLOR_BGR2RGB)),time)
   world=[];normalized=[]
   if result.pose_world_landmarks and result.pose_landmarks:
    for p,q in zip(result.pose_world_landmarks[0],result.pose_landmarks[0]):
     flags=[round(q.visibility or 0,5),int(0<=q.x<=1 and 0<=q.y<=1)]
     world.append([round(p.x,5),round(p.y,5),round(p.z,5),*flags]);normalized.append([round(q.x,5),round(q.y,5),round(q.z,5),*flags])
   frames.append([time,world,normalized])
 cap.release();clips.append({'id':clip['id'],'aspect':aspect,'sha256':clip['sha256'],'frames':frames})
(root/'datasets/pose/neck-landmarks.json.gz').write_bytes(gzip.compress(json.dumps({'version':2,'first_landmark':0,'model_sha256':manifest['model_sha256'],'clips':clips},separators=(',',':')).encode(),mtime=0))
print(f'{len(clips)} clips extracted; no source video is copied into the repository')
