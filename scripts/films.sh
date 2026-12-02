#!/usr/bin/env bash
set -euo pipefail
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
scene() {
  local id=$1 image=$2 title=$3 subtitle=$4
  ffmpeg -loglevel error -y -i "public/media/$image.webp" -vf "scale=840:470:force_original_aspect_ratio=increase,crop=840:470,zoompan=z='1+on*0.0007':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=100:s=720x404:fps=25,drawbox=x=0:y=287:w=iw:h=117:color=0x23352a@0.94:t=fill,drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf:text='$title':x=31:y=304:fontsize=32:fontcolor=0xfff8e7,drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:text='$subtitle':x=32:y=353:fontsize=16:fontcolor=0xfff8e7" -frames:v 100 -an -c:v libx264 -pix_fmt yuv420p -crf 26 "$scratch/$id.mp4"
}
scene s1 hero 'For the love of your pet' 'Kindred Paws Studio'
scene s2 oil 'The Classic Oil' 'Expressive brushwork and rich color'
scene s3 watercolor 'The Soft Watercolor' 'A little light and room for every whisker'
scene s4 acrylic 'The Bold Acrylic' 'Your favorite face in vivid color'
scene p1 hero 'Look for soft light' 'Try a window or a shady spot outdoors.'
scene p2 oil 'Get down to their level' 'Keep the eyes sharp and the whole face in view.'
scene p3 watercolor 'Upload the original' 'Choose a clear JPEG, PNG or WebP up to 8 MB.'
for spec in 'studio s1 s2 s3 s4' 'photo p1 p2 p3'; do
  read -r -a clips <<< "$spec"
  for clip in "${clips[@]:1}"; do printf "file '%s.mp4'\n" "$clip"; done > "$scratch/list"
  ffmpeg -loglevel error -y -f concat -safe 0 -i "$scratch/list" -c copy -movflags +faststart "public/media/${clips[0]}.mp4"
done
