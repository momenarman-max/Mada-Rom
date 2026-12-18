"""Second unseen study group using the frozen panel_check. No reference access."""
import csv
import numpy as np
import cv2
from panel_check import SOURCE,DEST,estimate
from wrist import require,checksum

PHOTOS = {
    "oman4-3.jpg": "BFDB557C684B2BC0124603794DB30CD9876D9657B0B56DBBB119A2AE199A72B6",
    "oman4-0.jpg": "1F6EFE4804FA8AC179227BC67BF325938E7ECCE5A85E20742BE463F5DA87AC42",
    "turkey4-0.png": "5E941C449D986A8C3F8479C6AF9C8A8BA0A879DF97EC4492F583F14C2491E84C",
    "turkey4-1.png": "3F9CF8E80EBBB3FB5B397115503497B01EE59B99F75448D2E8BC3138C5888A28",
}
# As for the first group, approximate coordinates in the published images only.
# The two examiners' hands may obscure part of the outline or fingertip.
SEEDS = {
    "oman-R": ("oman4-3.jpg",(379,315,492),(514,280,494),329,(122,106)),
    "oman-U": ("oman4-0.jpg",(409,183,364),(550,192,395),364,(513,103)),
    "dem-R": ("turkey4-0.png",(104,457,515),(24,435,514),140,(558,258)),
    "dem-N": ("turkey4-1.png",(172,205,287),(32,172,281),238,(271,453)),
    "dem-U": ("turkey4-1.png",(184,695,777),(27,664,764),251,(641,424)),
}


def main():
    rows = []
    for panel, (file, *inputs) in SEEDS.items():
        require(checksum(SOURCE/file)==PHOTOS[file].lower(),"unexpected image")
        image = cv2.imdecode(np.frombuffer((SOURCE/file).read_bytes(),np.uint8),cv2.IMREAD_COLOR)
        if inputs[0][0]>inputs[1][0]:
            # Express downward-pointing arms in upright coordinates.
            h,w = image.shape[:2]
            image = image[::-1,::-1]
            x,y = inputs[3]
            inputs = [*((h-1-r,w-1-b,w-1-a) for r,a,b in inputs[:2]), h-1-inputs[2],(w-1-x,h-1-y)]
        require(inputs[3][1]<inputs[2]<inputs[0][0]<inputs[1][0],"tip must be above the wrist and forearm")
        values = [estimate(image, inputs, r) for r in [6,10,14]]
        rows.append([panel,*values,np.median(values)])
    path = DEST/"panel_predictions2.csv"
    with path.open("w",newline="",encoding="utf-8") as handle:
        writer=csv.writer(handle)
        writer.writerow(["panel","narrow","nominal","wide","median"])
        writer.writerows(rows)
    print(len(rows),checksum(path))


if __name__=="__main__":
    main()
