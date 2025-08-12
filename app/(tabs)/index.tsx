import { Buffer } from 'buffer';
import RNFS from 'react-native-fs';
import { PDFDocument } from 'pdf-lib';
import Share from 'react-native-share';
import React, { useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import getBase64Grayscale from 'react-native-grayscale';
import * as ImageManipulator from 'expo-image-manipulator';
import { View, Text, Button, ActivityIndicator, Alert, ScrollView, Image } from 'react-native';

global.Buffer = global.Buffer || Buffer;

export default function TabOneScreen() {
  const [loading, setLoading] = useState(false);
  const [image, setImage] = useState<string | null>(null); // URI locale
  const [base64, setBase64] = useState<string | null>(null); // base64 couleur
  const [bwBase64, setBwBase64] = useState<string | null>(null); // base64 noir et blanc
  const [pdfPath, setPdfPath] = useState<string | null>(null);

  // 1. Sélection d'une image, redimensionnement et conversion en base64
  const pickImage = async () => {
    setPdfPath(null);
    setBwBase64(null);
    setBase64(null);
    setImage(null);

    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission refusée', "L'application a besoin d'accéder à la galerie.");
      return;
    }

    const res = await ImagePicker.launchImageLibraryAsync({
      base64: false,
      mediaTypes: ['images'],
      quality: 1,
    });

    if (!res.canceled && res.assets && res.assets.length > 0) {
      let uri = res.assets[0].uri;

      // Redimensionne l'image si trop grande (max 1000px de large)
      const manipResult = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: 1000 } }], {
        compress: 1,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      setImage(manipResult.uri);

      const filePath = manipResult.uri.replace('file://', '');
      const fileBase64 = await RNFS.readFile(filePath, 'base64');
      setBase64(fileBase64);
    }
  };

  // 2. Appliquer le filtre noir et blanc (conversion base64)
  const applyBW = async () => {
    if (!base64) return;
    setLoading(true);
    try {
      // Ajoute le préfixe si besoin
      const base64WithPrefix = base64.startsWith('data:image') ? base64 : `data:image/jpeg;base64,${base64}`;
      const bw = await getBase64Grayscale(base64WithPrefix);
      setBwBase64(bw);
    } catch (e) {
      Alert.alert('Erreur', "Impossible d'appliquer le filtre noir et blanc");
    }
    setLoading(false);
  };

  // 3. Générer le PDF à partir de l'image noir et blanc (base64)
  const generatePDF = async () => {
    if (!bwBase64) {
      Alert.alert('Erreur', 'Aucune image noir et blanc');
      return;
    }
    try {
      setLoading(true);
      // Détecte le format réel du buffer
      let cleanBase64 = bwBase64;
      let isPng = false;
      if (bwBase64.startsWith('data:image/png')) {
        cleanBase64 = bwBase64.replace(/^data:image\/png;base64,/, '');
        isPng = true;
      } else if (bwBase64.startsWith('data:image/jpeg') || bwBase64.startsWith('data:image/jpg')) {
        cleanBase64 = bwBase64.replace(/^data:image\/jpe?g;base64,/, '');
        isPng = false;
      } else {
        // Fallback: tente JPEG
        cleanBase64 = bwBase64.replace(/^data:image\/\w+;base64,/, '');
        isPng = false;
      }

      const buffer = Buffer.from(cleanBase64, 'base64');
      // Détection réelle par header
      if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
        isPng = true;
      }
      if (buffer[0] === 0xff && buffer[1] === 0xd8) {
        isPng = false;
      }

      const pdfDoc = await PDFDocument.create();
      let imageEmbed;
      if (isPng) {
        imageEmbed = await pdfDoc.embedPng(buffer);
      } else {
        imageEmbed = await pdfDoc.embedJpg(buffer);
      }

      // Format A4 (en points) : 595 x 842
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
        Sélectionne une photo d'ordonnance, applique le filtre noir et blanc (réel), puis génère un PDF SCOR.
      </Text>
      <View style={{ backgroundColor: '#eee', height: 1, marginVertical: 24, width: '80%' }} />
      <Button title="Sélectionner une photo" onPress={pickImage} />
      {image && (
        <View style={{ alignItems: 'center', marginTop: 20 }}>
          <Text style={{ fontWeight: 'bold', marginBottom: 8 }}>Aperçu couleur :</Text>
          <Image source={{ uri: image }} style={{ borderRadius: 8, height: 200, marginBottom: 10, width: 140 }} />
          <Button title="Appliquer le filtre noir et blanc" onPress={applyBW} />
        </View>
      )}
      {bwBase64 && (
        <View style={{ alignItems: 'center', marginTop: 20 }}>
          <Text style={{ fontWeight: 'bold', marginBottom: 8 }}>Aperçu noir et blanc (réel exporté) :</Text>
          <Image
            source={{ uri: `data:image/jpeg;base64,${bwBase64}` }}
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
