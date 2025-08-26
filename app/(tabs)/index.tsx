import { Buffer } from 'buffer';
import RNFS from 'react-native-fs';
import { PDFDocument } from 'pdf-lib';
import Share from 'react-native-share';
import React, { useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import Slider from '@react-native-community/slider';
import { View, Text, Button, ActivityIndicator, Alert, ScrollView, Image as RNImage } from 'react-native';
import {
  Canvas,
  useImage,
  useCanvasRef,
  Skia,
  TileMode,
  FilterMode,
  MipmapMode,
  Rect,
} from '@shopify/react-native-skia';

global.Buffer = global.Buffer || Buffer;

const SHADER_SRC = `
uniform shader image;
uniform float intensity; // 0 = gris doux, 1 = noir/blanc pur
vec4 main(vec2 xy) {
    vec4 texColor = image.eval(xy).rgba;
    float gray = dot(texColor.rgb, vec3(0.299, 0.587, 0.114));
    // Interpolation entre gris doux et noir/blanc pur
    float threshold = 0.5;
    float bw = mix(gray, step(threshold, gray), intensity);
    texColor.rgb = vec3(bw);
    return texColor;
}
`;

// Choisis la taille d'affichage (par exemple 350x500)
const CANVAS_WIDTH = 350;
const CANVAS_HEIGHT = 500;

export default function TabOneScreen() {
  const [loading, setLoading] = useState(false);
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [bwBase64, setBwBase64] = useState<string | null>(null);
  const [pdfPath, setPdfPath] = useState<string | null>(null);
  const [intensity, setIntensity] = useState(0.5);

  const skiaImage = useImage(imageUri || undefined);
  const canvasRef = useCanvasRef();

  // Sélection d'une image
  const pickImage = async () => {
    setPdfPath(null);
    setBwBase64(null);
    setImageUri(null);

    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission refusée', "L'application a besoin d'accéder à la galerie.");
      return;
    }

    const res = await ImagePicker.launchImageLibraryAsync({
      base64: false,
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 1,
    });

    if (!res.canceled && res.assets && res.assets.length > 0) {
      let uri = res.assets[0].uri;
      setImageUri(uri);
    }
  };

  // Appliquer le filtre et obtenir le base64 pour l'export
  const exportFilteredImage = async () => {
    if (!canvasRef.current) return;
    setLoading(true);
    try {
      const image = await canvasRef.current.makeImageSnapshot();
      const base64 = await image.encodeToBase64();
      setBwBase64(base64);
      Alert.alert('Succès', 'Image filtrée prête pour le PDF !');
    } catch (e) {
      Alert.alert('Erreur', "Impossible d'appliquer le filtre noir et blanc");
    }
    setLoading(false);
  };

  // Générer le PDF à partir de l'image noir et blanc (base64)
  const generatePDF = async () => {
    if (!bwBase64) {
      Alert.alert('Erreur', 'Aucune image noir et blanc');
      return;
    }
    try {
      setLoading(true);
      const buffer = Buffer.from(bwBase64, 'base64');
      const pdfDoc = await PDFDocument.create();
      const imageEmbed = await pdfDoc.embedPng(buffer);
      const page = pdfDoc.addPage([595, 842]);
      const scale = Math.min(595 / imageEmbed.width, 842 / imageEmbed.height);
      const imgWidth = imageEmbed.width * scale;
      const imgHeight = imageEmbed.height * scale;
      page.drawImage(imageEmbed, {
        height: imgHeight,
        width: imgWidth,
        x: (595 - imgWidth) / 2,
        y: (842 - imgHeight) / 2,
      });
      const pdfBytes = await pdfDoc.save();
      const newPdfPath = `${RNFS.DocumentDirectoryPath}/scor_output.pdf`;
      await RNFS.writeFile(newPdfPath, Buffer.from(pdfBytes).toString('base64'), 'base64');
      setPdfPath('file://' + newPdfPath);
      setLoading(false);
      Alert.alert('Succès', 'PDF SCOR généré !');
    } catch (err: any) {
      setLoading(false);
      Alert.alert('Erreur', err.message || 'Une erreur est survenue');
    }
  };

  const sharePDF = async () => {
    if (pdfPath) {
      await Share.open({ url: pdfPath });
    }
  };

  // Affichage du canvas Skia avec shader
  return (
    <ScrollView
      contentContainerStyle={{
        alignItems: 'center',
        backgroundColor: 'white',
        flexGrow: 1,
        justifyContent: 'center',
        paddingVertical: 40,
      }}
    >
      <Text style={{ color: '#222', fontSize: 24, fontWeight: 'bold' }}>Ordonnance → SCOR</Text>
      <Text style={{ color: '#222', fontFamily: 'monospace', fontSize: 12, marginTop: 8, textAlign: 'center' }}>
        Sélectionne une photo d'ordonnance, règle l'intensité du filtre noir et blanc, puis génère un PDF SCOR.
      </Text>
      <View style={{ backgroundColor: '#eee', height: 1, marginVertical: 24, width: '80%' }} />
      <Button title="Sélectionner une photo" onPress={pickImage} />
      {imageUri && skiaImage && (
        <View style={{ alignItems: 'center', marginTop: 20 }}>
          <Text style={{ fontWeight: 'bold', marginBottom: 8 }}>Aperçu avec filtre :</Text>
          <Canvas ref={canvasRef} style={{ height: CANVAS_HEIGHT, width: CANVAS_WIDTH }}>
            {skiaImage &&
              (() => {
                const shader = Skia.RuntimeEffect.Make(SHADER_SRC)!;
                const paint = Skia.Paint();

                // Taille réelle de l'image
                const imgW = skiaImage.width();
                const imgH = skiaImage.height();

                // Calcul du scale pour "contain"
                const scale = Math.min(CANVAS_WIDTH / imgW, CANVAS_HEIGHT / imgH);
                const drawW = imgW * scale;
                const drawH = imgH * scale;
                const offsetX = (CANVAS_WIDTH - drawW) / 2;
                const offsetY = (CANVAS_HEIGHT - drawH) / 2;

                // Matrice de transformation pour que le shader sample l'image en "contain"
                const matrix = Skia.Matrix();
                matrix.postScale(drawW / imgW, drawH / imgH);

                paint.setShader(
                  shader.makeShaderWithChildren(
                    [intensity],
                    [
                      skiaImage.makeShaderOptions(
                        TileMode.Clamp,
                        TileMode.Clamp,
                        FilterMode.Linear,
                        MipmapMode.None,
                        matrix,
                      ),
                    ],
                  ),
                );

                return <Rect x={offsetX} y={offsetY} width={drawW} height={drawH} paint={paint} />;
              })()}
          </Canvas>
          <Text>Intensité du filtre : {Math.round(intensity * 100)}</Text>
          <Slider
            style={{ height: 40, width: 200 }}
            minimumValue={0}
            maximumValue={1}
            step={0.01}
            value={intensity}
            onValueChange={setIntensity}
            minimumTrackTintColor="#1976D2"
            maximumTrackTintColor="#d3d3d3"
          />
          <Button title="Valider l'intensité et préparer l'image pour le PDF" onPress={exportFilteredImage} />
        </View>
      )}
      {bwBase64 && (
        <View style={{ alignItems: 'center', marginTop: 20 }}>
          <Text style={{ fontWeight: 'bold', marginBottom: 8 }}>Aperçu noir et blanc (pour export) :</Text>
          <RNImage
            source={{ uri: `data:image/png;base64,${bwBase64}` }}
            style={{ borderRadius: 8, height: 200, marginBottom: 10, width: 140 }}
          />
          <Button title="Générer le PDF SCOR" onPress={generatePDF} />
        </View>
      )}
      {loading && <ActivityIndicator size="large" color="#000" style={{ marginTop: 20 }} />}
      {pdfPath && (
        <View style={{ marginTop: 20 }}>
          <Text style={{ color: 'green', marginBottom: 8 }}>PDF SCOR généré !</Text>
          <Button title="Partager le PDF" onPress={sharePDF} />
        </View>
      )}
    </ScrollView>
  );
}
