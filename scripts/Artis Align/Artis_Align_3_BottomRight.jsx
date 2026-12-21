(function () {
  if (app.documents.length === 0) return;
  var doc = app.activeDocument;
  if (!doc.selection || doc.selection.typename === "TextRange" || !doc.selection.length) return;

  function getItemBounds(item) {
    if (item.typename === "GroupItem" && item.clipped) {
      for (var i = 0; i < item.pathItems.length; i++) {
        if (item.pathItems[i].clipping) return item.pathItems[i].geometricBounds;
      }
    }
    return item.geometricBounds;
  }

  var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;
  var abL = ab[0], abT = ab[1], abR = ab[2], abB = ab[3];
  var abCx = (abL + abR) / 2, abCy = (abT + abB) / 2;

  var sL = Infinity, sT = -Infinity, sR = -Infinity, sB = Infinity;
  for (var i = 0; i < doc.selection.length; i++) {
    var b = getItemBounds(doc.selection[i]);
    if (b[0] < sL) sL = b[0];
    if (b[1] > sT) sT = b[1];
    if (b[2] > sR) sR = b[2];
    if (b[3] < sB) sB = b[3];
  }
  var sCx = (sL + sR) / 2, sCy = (sT + sB) / 2;

  var pos = "br";
  var dx = 0, dy = 0;
  if (pos === "bl" || pos === "ml" || pos === "tl") dx = abL - sL;
  else if (pos === "bc" || pos === "mc" || pos === "tc") dx = abCx - sCx;
  else if (pos === "br" || pos === "mr" || pos === "tr") dx = abR - sR;

  if (pos === "tl" || pos === "tc" || pos === "tr") dy = abT - sT;
  else if (pos === "ml" || pos === "mc" || pos === "mr") dy = abCy - sCy;
  else if (pos === "bl" || pos === "bc" || pos === "br") dy = abB - sB;

  for (var j = 0; j < doc.selection.length; j++) {
    doc.selection[j].translate(dx, dy);
  }
})();
