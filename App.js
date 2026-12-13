import React, { useState, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  SafeAreaView,
  ScrollView,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { WebView } from 'react-native-webview';

const INSTRUMENTS = [
  { id: 'piano', label: 'Piano' },
  { id: 'trumpet', label: 'Trompete' },
  { id: 'flute', label: 'Flauta Transversal' },
];

const TEMPO_PRESETS = [
  { label: 'Largo', bpm: 50 },
  { label: 'Adagio', bpm: 70 },
  { label: 'Andante', bpm: 92 },
  { label: 'Moderato', bpm: 112 },
  { label: 'Allegro', bpm: 132 },
  { label: 'Presto', bpm: 180 },
];

function getTempoTerm(bpm) {
  if (bpm < 25) return 'Larghissimo (extremamente lento)';
  if (bpm < 40) return 'Grave (lento e solene)';
  if (bpm < 60) return 'Largo / Lento';
  if (bpm < 66) return 'Larghetto';
  if (bpm < 76) return 'Adagio (vagaroso)';
  if (bpm < 108) return 'Andante (andamento moderado)';
  if (bpm < 120) return 'Moderato';
  if (bpm < 156) return 'Allegro (rápido e animado)';
  if (bpm < 176) return 'Vivace (vivo)';
  if (bpm < 200) return 'Presto (muito rápido)';
  return 'Prestissimo (o mais rápido possível)';
}

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

const PDF_PICKER_HTML = `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #FFFFFF;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      overflow: hidden;
    }
    .pdf-btn-wrapper {
      position: relative;
      width: 100%;
      height: 48px;
      background-color: #EFF6FF;
      border: 1px solid #BFDBFE;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #1D4ED8;
      font-weight: 600;
      font-size: 15px;
    }
    .pdf-btn-wrapper input[type="file"] {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      opacity: 0;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="pdf-btn-wrapper">
    <span>Selecionar Ficheiro PDF</span>
    <input type="file" id="pdfInput" accept="application/pdf,.pdf" onchange="handlePdfSelect(event)" />
  </div>
  <script>
    function sendToApp(payload) {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify(payload));
      }
    }
    function handlePdfSelect(event) {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      sendToApp({ type: "FILE_READING" });
      const reader = new FileReader();
      reader.onload = function() {
        const result = reader.result || "";
        const base64 = result.includes(",") ? result.split(",")[1] : result;
        sendToApp({
          type: "FILE_READ_OK",
          base64: base64,
          fileName: file.name || "partitura.pdf",
          mimeType: "application/pdf"
        });
        event.target.value = "";
      };
      reader.onerror = function() {
        sendToApp({
          type: "FILE_READ_ERR",
          message: "Não foi possível ler o PDF selecionado."
        });
        event.target.value = "";
      };
      reader.readAsDataURL(file);
    }
  </script>
</body>
</html>
`;

const MULTI_INSTRUMENT_PLAYER_HTML = `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <script src="https://unpkg.com/tone@14.7.77/build/Tone.js"></script>
  <script src="https://unpkg.com/@tonejs/midi@2.0.28/build/Midi.js"></script>
</head>
<body style="margin:0;padding:0;background:transparent;">
<script>
  const synths = {
    piano: null,
    trumpet: null,
    flute: null
  };
  const readyMap = {
    piano: false,
    trumpet: false,
    flute: false
  };

  let activeInstrument = "piano";
  let currentMidi = null;
  let allNotes = [];
  let isPlaying = false;
  let playbackRate = 1.0;
  let baseBpm = 120;
  let targetBpm = 120;

  let currentSongPos = 0;
  let playAnchorSongPos = 0;
  let playAnchorTime = 0;
  let progressTimer = null;

  function sendToApp(payload) {
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }
  }

  function getEffectiveRate() {
    return (targetBpm / baseBpm) * playbackRate;
  }

  function reportProgress() {
    if (!currentMidi) return;
    if (isPlaying) {
      const elapsedReal = (performance.now() - playAnchorTime) / 1000;
      currentSongPos = Math.min(
        currentMidi.duration,
        playAnchorSongPos + elapsedReal * getEffectiveRate()
      );
    }
    sendToApp({
      type: "PROGRESS",
      pos: currentSongPos,
      duration: currentMidi.duration || 0
    });
  }

  function createFallbackSynth(type) {
    if (type === "trumpet") {
      const filter = new Tone.Filter(2300, "lowpass").toDestination();
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "sawtooth" },
        envelope: { attack: 0.06, decay: 0.15, sustain: 0.75, release: 0.25 }
      }).connect(filter);
      synth.volume.value = -6;
      return synth;
    }
    if (type === "flute") {
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "sine" },
        envelope: { attack: 0.09, decay: 0.12, sustain: 0.85, release: 0.3 }
      }).toDestination();
      synth.volume.value = -2;
      return synth;
    }
    const synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "triangle" },
      envelope: { attack: 0.01, decay: 0.4, sustain: 0.2, release: 0.8 }
    }).toDestination();
    return synth;
  }

  function markReady(inst) {
    if (readyMap[inst]) return;
    readyMap[inst] = true;
    sendToApp({
      type: "INSTRUMENT_READY",
      instrument: inst,
      readyMap: readyMap
    });
  }

  function initAllInstruments() {
    synths.piano = new Tone.Sampler({
      urls: {
        A0: "A0.mp3", C1: "C1.mp3", "D#1": "Ds1.mp3", "F#1": "Fs1.mp3",
        A1: "A1.mp3", C2: "C2.mp3", "D#2": "Ds2.mp3", "F#2": "Fs2.mp3",
        A2: "A2.mp3", C3: "C3.mp3", "D#3": "Ds3.mp3", "F#3": "Fs3.mp3",
        A3: "A3.mp3", C4: "C4.mp3", "D#4": "Ds4.mp3", "F#4": "Fs4.mp3",
        A4: "A4.mp3", C5: "C5.mp3", "D#5": "Ds5.mp3", "F#5": "Fs5.mp3",
        A5: "A5.mp3", C6: "C6.mp3", "D#6": "Ds6.mp3", "F#6": "Fs6.mp3",
        A6: "A6.mp3", C7: "C7.mp3", "D#7": "Ds7.mp3", "F#7": "Fs7.mp3",
        A7: "A7.mp3", C8: "C8.mp3"
      },
      release: 1,
      baseUrl: "https://tonejs.github.io/audio/salamander/",
      onload: function() { markReady("piano"); },
      onerror: function() {
        synths.piano = createFallbackSynth("piano");
        markReady("piano");
      }
    }).toDestination();

    synths.trumpet = new Tone.Sampler({
      urls: {
        F3: "F3.mp3",
        A3: "A3.mp3",
        C4: "C4.mp3",
        "D#4": "Ds4.mp3",
        F4: "F4.mp3",
        G4: "G4.mp3",
        "A#4": "As4.mp3",
        D5: "D5.mp3",
        F5: "F5.mp3",
        A5: "A5.mp3",
        C6: "C6.mp3"
      },
      release: 0.35,
      baseUrl: "https://nbrosowsky.github.io/tonejs-instruments/samples/trumpet/",
      onload: function() {
        synths.trumpet.volume.value = -4;
        markReady("trumpet");
      },
      onerror: function() {
        synths.trumpet = createFallbackSynth("trumpet");
        markReady("trumpet");
      }
    }).toDestination();

    synths.flute = new Tone.Sampler({
      urls: {
        C4: "C4.mp3",
        E4: "E4.mp3",
        A4: "A4.mp3",
        C5: "C5.mp3",
        E5: "E5.mp3",
        A5: "A5.mp3",
        C6: "C6.mp3",
        E6: "E6.mp3",
        A6: "A6.mp3",
        C7: "C7.mp3"
      },
      release: 0.4,
      baseUrl: "https://nbrosowsky.github.io/tonejs-instruments/samples/flute/",
      onload: function() {
        synths.flute.volume.value = 2;
        markReady("flute");
      },
      onerror: function() {
        synths.flute = createFallbackSynth("flute");
        markReady("flute");
      }
    }).toDestination();

    setTimeout(function() {
      ["piano", "trumpet", "flute"].forEach(function(inst) {
        if (!readyMap[inst]) {
          synths[inst] = createFallbackSynth(inst);
          markReady(inst);
        }
      });
    }, 9000);
  }

  function releaseAllVoices() {
    ["piano", "trumpet", "flute"].forEach(function(inst) {
      if (synths[inst] && typeof synths[inst].releaseAll === "function") {
        try { synths[inst].releaseAll(); } catch (e) {}
      }
    });
  }

  async function testActiveInstrument() {
    const voice = synths[activeInstrument];
    if (!voice) return;
    await Tone.start();
    releaseAllVoices();
    const now = Tone.now();
    if (activeInstrument === "flute") {
      voice.triggerAttackRelease("C5", "8n", now);
      voice.triggerAttackRelease("E5", "8n", now + 0.25);
      voice.triggerAttackRelease("G5", "8n", now + 0.5);
      voice.triggerAttackRelease("C6", "4n", now + 0.75);
    } else {
      voice.triggerAttackRelease("C4", "8n", now);
      voice.triggerAttackRelease("E4", "8n", now + 0.25);
      voice.triggerAttackRelease("G4", "8n", now + 0.5);
      voice.triggerAttackRelease("C5", "4n", now + 0.75);
    }
  }

  function base64ToArrayBuffer(base64) {
    const clean = base64.includes(",") ? base64.split(",")[1] : base64;
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function clearSchedule() {
    Tone.Transport.stop();
    Tone.Transport.cancel();
    releaseAllVoices();
    if (progressTimer) {
      clearInterval(progressTimer);
      progressTimer = null;
    }
    isPlaying = false;
  }

  function loadMidiBase64(base64) {
    try {
      clearSchedule();
      currentSongPos = 0;
      const buffer = base64ToArrayBuffer(base64);
      currentMidi = new Midi(buffer);

      allNotes = [];
      currentMidi.tracks.forEach(function(t) {
        t.notes.forEach(function(n) {
          allNotes.push({
            name: n.name,
            time: n.time,
            duration: n.duration,
            velocity: n.velocity
          });
        });
      });
      allNotes.sort(function(a, b) { return a.time - b.time; });

      if (currentMidi.header && currentMidi.header.tempos && currentMidi.header.tempos.length > 0) {
        baseBpm = Math.round(currentMidi.header.tempos[0].bpm) || 120;
      } else {
        baseBpm = 120;
      }
      targetBpm = baseBpm;

      sendToApp({
        type: "MIDI_LOADED",
        notes: allNotes.length,
        bpm: baseBpm,
        duration: currentMidi.duration || 0
      });
    } catch (err) {
      sendToApp({ type: "ERROR", message: "Erro ao ler MIDI: " + err.message });
    }
  }

  async function playMidi(startFromPos) {
    const voice = synths[activeInstrument];
    if (!currentMidi || !voice) return;
    await Tone.start();

    const startPos = typeof startFromPos === "number" ? startFromPos : currentSongPos;
    clearSchedule();

    const rate = getEffectiveRate();

    allNotes.forEach(function(note) {
      if (note.time >= startPos - 0.05) {
        const relStart = Math.max(0, note.time - startPos) / rate;
        const relDur = note.duration / rate;
        Tone.Transport.schedule(function(time) {
          const currentVoice = synths[activeInstrument];
          if (currentVoice) {
            currentVoice.triggerAttackRelease(note.name, relDur, time, note.velocity);
          }
        }, relStart);
      }
    });

    const remainingDur = Math.max(0.2, (currentMidi.duration - startPos) / rate) + 0.4;
    Tone.Transport.schedule(function() {
      clearSchedule();
      currentSongPos = 0;
      reportProgress();
      sendToApp({ type: "STATE", playing: false });
    }, remainingDur);

    playAnchorSongPos = startPos;
    playAnchorTime = performance.now();
    Tone.Transport.start();
    isPlaying = true;
    sendToApp({ type: "STATE", playing: true });

    progressTimer = setInterval(reportProgress, 150);
  }

  function pauseMidi() {
    if (isPlaying) {
      const elapsedReal = (performance.now() - playAnchorTime) / 1000;
      currentSongPos = playAnchorSongPos + elapsedReal * getEffectiveRate();
    }
    clearSchedule();
    reportProgress();
    sendToApp({ type: "STATE", playing: false });
  }

  function stopMidi() {
    clearSchedule();
    currentSongPos = 0;
    reportProgress();
    sendToApp({ type: "STATE", playing: false });
  }

  function seekMidi(targetPos) {
    if (!currentMidi) return;
    const clamped = Math.max(0, Math.min(currentMidi.duration || 0, targetPos));
    const wasPlaying = isPlaying;
    clearSchedule();
    currentSongPos = clamped;
    reportProgress();
    if (wasPlaying) {
      playMidi(currentSongPos);
    }
  }

  function setInstrument(inst) {
    if (isPlaying) return;
    if (!synths[inst]) return;
    releaseAllVoices();
    activeInstrument = inst;
    sendToApp({ type: "INSTRUMENT_CHANGED", instrument: inst });
  }

  function handleMessage(event) {
    try {
      const data = JSON.parse(event.data);
      if (data.type === "TEST_INSTRUMENT") testActiveInstrument();
      if (data.type === "SET_INSTRUMENT") setInstrument(data.instrument);
      if (data.type === "LOAD_MIDI") loadMidiBase64(data.base64);
      if (data.type === "PLAY") playMidi();
      if (data.type === "PAUSE") pauseMidi();
      if (data.type === "STOP") stopMidi();
      if (data.type === "SEEK") seekMidi(data.pos);
      if (data.type === "SET_RATE") {
        const wasPlaying = isPlaying;
        if (wasPlaying) {
          const elapsedReal = (performance.now() - playAnchorTime) / 1000;
          currentSongPos = playAnchorSongPos + elapsedReal * getEffectiveRate();
        }
        playbackRate = data.rate;
        reportProgress();
        if (wasPlaying) playMidi(currentSongPos);
      }
      if (data.type === "SET_BPM") {
        const wasPlaying = isPlaying;
        if (wasPlaying) {
          const elapsedReal = (performance.now() - playAnchorTime) / 1000;
          currentSongPos = playAnchorSongPos + elapsedReal * getEffectiveRate();
        }
        targetBpm = data.bpm;
        reportProgress();
        if (wasPlaying) playMidi(currentSongPos);
      }
    } catch (e) {}
  }

  document.addEventListener("message", handleMessage);
  window.addEventListener("message", handleMessage);
  initAllInstruments();
</script>
</body>
</html>
`;

export default function App() {
  const playerWebViewRef = useRef(null);
  const [serverUrl, setServerUrl] = useState('');
  const [readyInstruments, setReadyInstruments] = useState({
    piano: false,
    trumpet: false,
    flute: false,
  });
  const [selectedInstrument, setSelectedInstrument] = useState('piano');
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState('A carregar timbres dos instrumentos...');
  const [hasMidi, setHasMidi] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [rate, setRate] = useState(1.0);
  const [detectedBpm, setDetectedBpm] = useState(120);
  const [bpm, setBpm] = useState(120);
  const [bpmInput, setBpmInput] = useState('120');

  const [songPos, setSongPos] = useState(0);
  const [songDuration, setSongDuration] = useState(0);
  const [barWidth, setBarWidth] = useState(0);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubRatio, setScrubRatio] = useState(0);

  const sendCommand = (payload) => {
    if (playerWebViewRef.current) {
      playerWebViewRef.current.postMessage(JSON.stringify(payload));
    }
  };

  const currentInstObj =
    INSTRUMENTS.find((item) => item.id === selectedInstrument) || INSTRUMENTS[0];
  const isCurrentInstrumentReady = !!readyInstruments[selectedInstrument];

  const handleSelectInstrument = (instId) => {
    if (isPlaying) {
      Alert.alert(
        'Reprodução em curso',
        'Pare ou pause a música antes de trocar de instrumento.'
      );
      return;
    }
    setSelectedInstrument(instId);
    sendCommand({ type: 'SET_INSTRUMENT', instrument: instId });
  };

  const effectiveRate = (bpm / (detectedBpm || 120)) * rate;
  const currentRatio = isScrubbing
    ? scrubRatio
    : songDuration > 0
      ? Math.min(1, Math.max(0, songPos / songDuration))
      : 0;

  const displayedCurrentSec = (currentRatio * songDuration) / (effectiveRate || 1);
  const displayedTotalSec = songDuration / (effectiveRate || 1);

  const seekToRatio = (ratio) => {
    if (!hasMidi || songDuration <= 0) return;
    const clampedRatio = Math.min(1, Math.max(0, ratio));
    const targetPos = clampedRatio * songDuration;
    setSongPos(targetPos);
    sendCommand({ type: 'SEEK', pos: targetPos });
  };

  const skipByRealSeconds = (deltaRealSec) => {
    if (!hasMidi || songDuration <= 0) return;
    const deltaSongPos = deltaRealSec * (effectiveRate || 1);
    const targetPos = Math.min(songDuration, Math.max(0, songPos + deltaSongPos));
    setSongPos(targetPos);
    sendCommand({ type: 'SEEK', pos: targetPos });
  };

  const handleScrubTouch = (evt, commit) => {
    if (!hasMidi || barWidth <= 0) return;
    const x = evt.nativeEvent.locationX;
    const ratio = Math.min(1, Math.max(0, x / barWidth));
    if (commit) {
      setIsScrubbing(false);
      seekToRatio(ratio);
    } else {
      setIsScrubbing(true);
      setScrubRatio(ratio);
    }
  };

  const applyBpm = (newBpmValue) => {
    const clamped = Math.min(260, Math.max(20, Math.round(newBpmValue)));
    setBpm(clamped);
    setBpmInput(String(clamped));
    sendCommand({ type: 'SET_BPM', bpm: clamped });
  };

  const handleBpmTextChange = (text) => {
    const digitsOnly = text.replace(/[^0-9]/g, '');
    setBpmInput(digitsOnly);
    const parsed = parseInt(digitsOnly, 10);
    if (!isNaN(parsed) && parsed >= 20 && parsed <= 260) {
      setBpm(parsed);
      sendCommand({ type: 'SET_BPM', bpm: parsed });
    }
  };

  const handleBpmInputCommit = () => {
    const parsed = parseInt(bpmInput, 10);
    if (isNaN(parsed)) {
      setBpmInput(String(bpm));
    } else {
      applyBpm(parsed);
    }
  };

  const sendBase64ToServer = async (base64Data, fileName, mimeType) => {
    const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl || !cleanUrl.startsWith('http')) {
      setLoading(false);
      Alert.alert(
        'Falta o link do Colab',
        'Cole o link https://...trycloudflare.com no campo "Link do Servidor" no topo da tela.'
      );
      return;
    }

    setLoading(true);
    setHasMidi(false);
    setIsPlaying(false);
    setSongPos(0);
    setSongDuration(0);
    setStatusText('A IA está a ler a partitura... aguarde.');

    try {
      const response = await fetch(`${cleanUrl}/scan_base64`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          filename: fileName,
          content_type: mimeType,
          data_base64: base64Data,
        }),
      });

      const responseText = await response.text();
      let data = {};
      try {
        data = JSON.parse(responseText);
      } catch (e) {}

      if (!response.ok) {
        throw new Error(data.detail || `Erro no servidor (${response.status})`);
      }

      if (!data.midi_base64) {
        throw new Error('O servidor não devolveu os dados musicais.');
      }

      sendCommand({ type: 'LOAD_MIDI', base64: data.midi_base64 });
      setLoading(false);
    } catch (error) {
      setLoading(false);
      setStatusText('Falha ao ler partitura ou ligar ao servidor.');
      Alert.alert('Aviso', error.message || 'Erro desconhecido ao enviar.');
    }
  };

  const handleWebViewMessage = (event) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'INSTRUMENT_READY') {
        setReadyInstruments((prev) => ({
          ...prev,
          ...(data.readyMap || {}),
          [data.instrument]: true,
        }));
        if (data.instrument === 'piano') {
          setStatusText('Instrumentos prontos. Cole o link do Colab e envie a partitura.');
        }
      } else if (data.type === 'FILE_READING') {
        setLoading(true);
        setStatusText('A preparar o ficheiro PDF...');
      } else if (data.type === 'FILE_READ_OK') {
        sendBase64ToServer(data.base64, data.fileName, data.mimeType);
      } else if (data.type === 'FILE_READ_ERR') {
        setLoading(false);
        setStatusText('Erro ao ler o ficheiro PDF.');
        Alert.alert('Aviso', data.message);
      } else if (data.type === 'MIDI_LOADED') {
        setHasMidi(true);
        const initialBpm = data.bpm || 120;
        setDetectedBpm(initialBpm);
        setBpm(initialBpm);
        setBpmInput(String(initialBpm));
        setRate(1.0);
        setSongPos(0);
        setSongDuration(data.duration || 0);
        setStatusText(`Partitura lida com sucesso (${data.notes} notas).`);
      } else if (data.type === 'PROGRESS') {
        if (!isScrubbing) {
          setSongPos(data.pos || 0);
          if (typeof data.duration === 'number') {
            setSongDuration(data.duration);
          }
        }
      } else if (data.type === 'STATE') {
        setIsPlaying(data.playing);
      } else if (data.type === 'ERROR') {
        Alert.alert('Aviso', data.message);
      }
    } catch (e) {}
  };

  const handleTakePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permissão necessária', 'Permita o acesso à câmara nas definições.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      quality: 0.85,
      base64: true,
    });

    if (!result.canceled) {
      const asset = result.assets ? result.assets[0] : result;
      if (asset?.base64) {
        sendBase64ToServer(asset.base64, 'partitura.jpg', 'image/jpeg');
      }
    }
  };

  const handlePickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      allowsEditing: true,
      quality: 0.85,
      base64: true,
    });

    if (!result.canceled) {
      const asset = result.assets ? result.assets[0] : result;
      if (asset?.base64) {
        sendBase64ToServer(asset.base64, 'partitura.jpg', 'image/jpeg');
      }
    }
  };

  const changeSpeed = (newRate) => {
    setRate(newRate);
    sendCommand({ type: 'SET_RATE', rate: newRate });
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Leitor de Partituras IA</Text>
        <Text style={styles.subtitle}>Digitalize por foto ou PDF e ouça no instrumento</Text>

        <View style={styles.statusBox}>
          <Text style={styles.statusText}>{statusText}</Text>
          {loading && <ActivityIndicator size="large" color="#2563EB" style={{ marginTop: 12 }} />}
          {isCurrentInstrumentReady && !isPlaying && (
            <TouchableOpacity
              style={styles.testAudioBtn}
              onPress={() => sendCommand({ type: 'TEST_INSTRUMENT' })}>
              <Text style={styles.testAudioText}>Testar som: {currentInstObj.label}</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Campo para colar o link do Google Colab diretamente no celular */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>1. Link do Servidor (Google Colab)</Text>
          <View style={styles.urlRow}>
            <TextInput
              style={styles.urlInput}
              value={serverUrl}
              onChangeText={setServerUrl}
              placeholder="Cole aqui https://....trycloudflare.com"
              placeholderTextColor="#94A3B8"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            {serverUrl.length > 0 && (
              <TouchableOpacity style={styles.clearUrlBtn} onPress={() => setServerUrl('')}>
                <Text style={styles.clearUrlText}>Limpar</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>2. Enviar Partitura</Text>

          <TouchableOpacity
            style={styles.primaryButton}
            onPress={handleTakePhoto}
            disabled={loading}>
            <Text style={styles.buttonText}>Tirar Foto da Partitura</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={handlePickImage}
            disabled={loading}>
            <Text style={styles.secondaryButtonText}>Escolher Foto da Galeria</Text>
          </TouchableOpacity>

          <View
            style={styles.pdfWebViewContainer}
            pointerEvents={loading ? 'none' : 'auto'}>
            <WebView
              source={{ html: PDF_PICKER_HTML }}
              originWhitelist={['*']}
              allowFileAccess={true}
              onMessage={handleWebViewMessage}
              javaScriptEnabled
              domStorageEnabled
              scrollEnabled={false}
            />
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.instHeader}>
            <Text style={styles.sectionTitleNoMargin}>3. Instrumento</Text>
            <Text style={[styles.instLockHint, isPlaying && styles.instLockHintActive]}>
              {isPlaying ? 'Pare a música para trocar' : 'Troca liberada'}
            </Text>
          </View>

          <View style={styles.instRow}>
            {INSTRUMENTS.map((inst) => {
              const isSelected = selectedInstrument === inst.id;
              const isReady = !!readyInstruments[inst.id];
              const isDisabled = isPlaying || !isReady;
              return (
                <TouchableOpacity
                  key={inst.id}
                  style={[
                    styles.instBtn,
                    isSelected && styles.instBtnActive,
                    isDisabled && !isSelected && styles.instBtnDisabled,
                  ]}
                  disabled={isDisabled}
                  onPress={() => handleSelectInstrument(inst.id)}>
                  <Text
                    style={[
                      styles.instBtnText,
                      isSelected && styles.instBtnTextActive,
                    ]}>
                    {isReady ? inst.label : `${inst.label}...`}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={[styles.card, !hasMidi && styles.cardDisabled]}>
          <Text style={styles.sectionTitle}>4. Andamento e Reprodução</Text>

          <View style={styles.seekBox}>
            <View style={styles.timeRow}>
              <Text style={styles.timeText}>{formatTime(displayedCurrentSec)}</Text>
              <Text style={styles.seekHint}>Toque ou arraste na barra</Text>
              <Text style={styles.timeText}>{formatTime(displayedTotalSec)}</Text>
            </View>

            <View
              style={styles.seekTouchArea}
              onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
              onStartShouldSetResponder={() => hasMidi}
              onMoveShouldSetResponder={() => hasMidi}
              onResponderGrant={(e) => handleScrubTouch(e, false)}
              onResponderMove={(e) => handleScrubTouch(e, false)}
              onResponderRelease={(e) => handleScrubTouch(e, true)}>
              <View style={styles.seekTrack} pointerEvents="none">
                <View style={[styles.seekFill, { width: `${currentRatio * 100}%` }]} />
              </View>
              <View
                style={[styles.seekThumb, { left: `${currentRatio * 100}%` }]}
                pointerEvents="none"
              />
            </View>

            <View style={styles.jumpRow}>
              <TouchableOpacity
                style={styles.jumpBtn}
                disabled={!hasMidi}
                onPress={() => seekToRatio(0)}>
                <Text style={styles.jumpBtnText}>⏮ Início</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.jumpBtn}
                disabled={!hasMidi}
                onPress={() => skipByRealSeconds(-5)}>
                <Text style={styles.jumpBtnText}>-5s</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.jumpBtn}
                disabled={!hasMidi}
                onPress={() => skipByRealSeconds(5)}>
                <Text style={styles.jumpBtnText}>+5s</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.bpmBox}>
            <View style={styles.bpmHeader}>
              <Text style={styles.bpmTitle}>Andamento (BPM)</Text>
              <Text style={styles.bpmDetected}>Padrão lido: {detectedBpm}</Text>
            </View>

            <View style={styles.bpmControlRow}>
              <TouchableOpacity
                style={styles.stepBtn}
                disabled={!hasMidi}
                onPress={() => applyBpm(bpm - 1)}>
                <Text style={styles.stepBtnText}>-1</Text>
              </TouchableOpacity>

              <View style={styles.bpmInputWrapper}>
                <TextInput
                  style={styles.bpmInput}
                  value={bpmInput}
                  onChangeText={handleBpmTextChange}
                  onEndEditing={handleBpmInputCommit}
                  onSubmitEditing={handleBpmInputCommit}
                  keyboardType="numeric"
                  maxLength={3}
                  editable={hasMidi}
                  selectTextOnFocus
                />
                <Text style={styles.bpmUnit}>♩ = BPM</Text>
              </View>

              <TouchableOpacity
                style={styles.stepBtn}
                disabled={!hasMidi}
                onPress={() => applyBpm(bpm + 1)}>
                <Text style={styles.stepBtnText}>+1</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.tempoTermText}>{getTempoTerm(bpm)}</Text>

            <View style={styles.presetsGrid}>
              {TEMPO_PRESETS.map((item) => {
                const isSelected = bpm === item.bpm;
                return (
                  <TouchableOpacity
                    key={item.label}
                    style={[styles.presetChip, isSelected && styles.presetChipActive]}
                    disabled={!hasMidi}
                    onPress={() => applyBpm(item.bpm)}>
                    <Text style={[styles.presetLabel, isSelected && styles.presetTextActive]}>
                      {item.label}
                    </Text>
                    <Text style={[styles.presetBpm, isSelected && styles.presetTextActive]}>
                      {item.bpm}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={styles.row}>
            <TouchableOpacity
              style={[
                styles.playButton,
                (!hasMidi || !isCurrentInstrumentReady) && styles.disabledBtn,
              ]}
              disabled={!hasMidi || !isCurrentInstrumentReady}
              onPress={() => sendCommand({ type: isPlaying ? 'PAUSE' : 'PLAY' })}>
              <Text style={styles.buttonText}>{isPlaying ? 'Pausar' : 'Tocar'}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.stopButton, !hasMidi && styles.disabledBtn]}
              disabled={!hasMidi}
              onPress={() => sendCommand({ type: 'STOP' })}>
              <Text style={styles.buttonText}>Parar</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.speedLabel}>Velocidade de estudo:</Text>
          <View style={styles.row}>
            {[0.75, 1.0, 1.25].map((spd) => (
              <TouchableOpacity
                key={spd}
                style={[styles.speedBtn, rate === spd && styles.speedBtnActive]}
                disabled={!hasMidi}
                onPress={() => changeSpeed(spd)}>
                <Text style={[styles.speedText, rate === spd && styles.speedTextActive]}>
                  {spd}x
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </ScrollView>

      <View style={{ height: 0, width: 0, overflow: 'hidden' }}>
        <WebView
          ref={playerWebViewRef}
          source={{ html: MULTI_INSTRUMENT_PLAYER_HTML }}
          originWhitelist={['*']}
          onMessage={handleWebViewMessage}
          javaScriptEnabled
          domStorageEnabled
          mediaPlaybackRequiresUserAction={false}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F1F5F9' },
  scroll: { padding: 20, paddingTop: 40 },
  title: { fontSize: 24, fontWeight: 'bold', color: '#0F172A', textAlign: 'center' },
  subtitle: { fontSize: 14, color: '#475569', textAlign: 'center', marginBottom: 20 },
  statusBox: {
    backgroundColor: '#E2E8F0',
    padding: 14,
    borderRadius: 10,
    marginBottom: 18,
    alignItems: 'center',
  },
  statusText: { color: '#1E293B', fontSize: 14, fontWeight: '500', textAlign: 'center' },
  testAudioBtn: {
    marginTop: 10,
    paddingVertical: 6,
    paddingHorizontal: 14,
    backgroundColor: '#CBD5E1',
    borderRadius: 20,
  },
  testAudioText: { fontSize: 12, fontWeight: '600', color: '#0F172A' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    elevation: 2,
  },
  cardDisabled: { opacity: 0.55 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A', marginBottom: 12 },
  sectionTitleNoMargin: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  urlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  urlInput: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 13,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
  },
  clearUrlBtn: {
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  clearUrlText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  instHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  instLockHint: {
    fontSize: 12,
    fontWeight: '600',
    color: '#16A34A',
  },
  instLockHintActive: {
    color: '#D97706',
  },
  instRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  instBtn: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 6,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  instBtnActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  instBtnDisabled: {
    opacity: 0.45,
  },
  instBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E293B',
    textAlign: 'center',
  },
  instBtnTextActive: {
    color: '#FFFFFF',
  },
  primaryButton: {
    backgroundColor: '#2563EB',
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 10,
  },
  secondaryButton: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    padding: 13,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 10,
  },
  pdfWebViewContainer: {
    height: 48,
    width: '100%',
    marginBottom: 4,
    overflow: 'hidden',
  },
  seekBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  timeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
    fontVariant: ['tabular-nums'],
  },
  seekHint: {
    fontSize: 11,
    color: '#64748B',
  },
  seekTouchArea: {
    height: 36,
    justifyContent: 'center',
    position: 'relative',
  },
  seekTrack: {
    height: 8,
    backgroundColor: '#CBD5E1',
    borderRadius: 4,
    overflow: 'hidden',
  },
  seekFill: {
    height: '100%',
    backgroundColor: '#2563EB',
  },
  seekThumb: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#1D4ED8',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    marginLeft: -10,
    elevation: 3,
  },
  jumpRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 6,
  },
  jumpBtn: {
    flex: 1,
    paddingVertical: 7,
    backgroundColor: '#E2E8F0',
    borderRadius: 6,
    alignItems: 'center',
  },
  jumpBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E293B',
  },
  bpmBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  bpmHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  bpmTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  bpmDetected: { fontSize: 12, color: '#64748B' },
  bpmControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  stepBtn: {
    width: 48,
    height: 48,
    backgroundColor: '#E2E8F0',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  bpmInputWrapper: {
    flex: 1,
    height: 48,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  bpmInput: {
    fontSize: 20,
    fontWeight: '700',
    color: '#0F172A',
    textAlign: 'center',
    minWidth: 54,
    padding: 0,
  },
  bpmUnit: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
    marginLeft: 6,
  },
  tempoTermText: {
    marginTop: 8,
    marginBottom: 10,
    fontSize: 13,
    fontWeight: '600',
    color: '#1D4ED8',
    textAlign: 'center',
  },
  presetsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 6,
  },
  presetChip: {
    width: '31.5%',
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
  },
  presetChipActive: {
    backgroundColor: '#1E293B',
    borderColor: '#1E293B',
  },
  presetLabel: { fontSize: 11, fontWeight: '700', color: '#334155' },
  presetBpm: { fontSize: 11, color: '#64748B' },
  presetTextActive: { color: '#FFFFFF' },
  buttonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  secondaryButtonText: { color: '#1D4ED8', fontWeight: '600', fontSize: 15 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  playButton: {
    flex: 2,
    backgroundColor: '#16A34A',
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  stopButton: {
    flex: 1,
    backgroundColor: '#DC2626',
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  disabledBtn: { backgroundColor: '#94A3B8' },
  speedLabel: { marginTop: 14, marginBottom: 8, fontSize: 13, color: '#475569' },
  speedBtn: {
    flex: 1,
    padding: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
  },
  speedBtnActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  speedText: { color: '#334155', fontWeight: '600' },
  speedTextActive: { color: '#FFFFFF' },
});