package com.monify.player.voice;

import android.Manifest;
import android.app.*;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.*;
import android.os.*;
import android.util.Log;
import com.k2fsa.sherpa.onnx.*;
import com.monify.player.MainActivity;
import com.monify.player.R;
import org.apache.commons.compress.archivers.tar.*;
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;
import org.vosk.android.RecognitionListener;
import org.vosk.android.SpeechService;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.*;

public class VoiceControlService extends Service implements RecognitionListener {
 public static final String ACTION_START="com.monify.player.voice.START", ACTION_START_WAKE="com.monify.player.voice.START_WAKE", ACTION_STOP="com.monify.player.voice.STOP", ACTION_EVENT="com.monify.player.voice.EVENT", ACTION_WAKE_EVENT="com.monify.player.wake.EVENT";
 private static final String TAG="MusicJPVoice", CHANNEL="music_voice_control_quiet_v2";
 private static final int NOTIFICATION=6107, RATE=16000;
 private static final String VOSK="vosk-model-small-en-in-0.4", VOSK_URL="https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip", VOSK_HASH="20663dcac4d5cb783a579c54d98339344a688e4ec6e1b4a4b059fd1235454cc7";
 private static final String KWS="sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01", KWS_URL="https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01-mobile.tar.bz2";
 private final ExecutorService worker=Executors.newSingleThreadExecutor();
 private final Handler handler=new Handler(Looper.getMainLooper());
 private volatile boolean active, commandOnly, switching, handled;
 private volatile long deadline;
 private KeywordSpotter spotter; private OnlineStream stream; private AudioRecord recorder; private Thread capture;
 private Model voskModel; private Recognizer recognizer; private SpeechService speech;

 @Override public int onStartCommand(Intent i,int f,int id) {
  if(i==null)return START_NOT_STICKY;
  if(ACTION_STOP.equals(i.getAction())) stopListening();
  else if(ACTION_START_WAKE.equals(i.getAction())) {commandOnly=false;if(!active)startListening();}
  else if(ACTION_START.equals(i.getAction())) {commandOnly=true;if(!active)startListening();else worker.execute(()->{releaseCapture();startCommand();});}
  return START_NOT_STICKY;
 }
 private void startListening(){
  if(active)return; active=true; foreground();
  emit("state","","Preparing offline wake-word model",-9999);
  worker.execute(()->{try{if(commandOnly)startCommand();else{initSpotter();startKws();emit("state","","Listening",-9999);wake("listening","Listening locally for MusicJP");}}catch(Exception e){fail("Wake-word setup failed: "+e.getMessage(),e);}});
 }
 private void initSpotter() throws Exception {
  if(spotter!=null)return; File d=installKws(); String enc=file(d,"encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx","encoder-epoch-12-avg-2-chunk-16-left-64.onnx");
  String join=file(d,"joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx","joiner-epoch-12-avg-2-chunk-16-left-64.onnx");
  OnlineModelConfig m=OnlineModelConfig.builder().setTransducer(OnlineTransducerModelConfig.builder().setEncoder(enc).setDecoder(file(d,"decoder-epoch-12-avg-2-chunk-16-left-64.onnx")).setJoiner(join).build()).setTokens(file(d,"tokens.txt")).setNumThreads(2).setProvider("cpu").setModelType("zipformer2").setDebug(false).build();
  spotter=new KeywordSpotter(KeywordSpotterConfig.builder().setFeatureConfig(FeatureConfig.builder().setSampleRate(RATE).setFeatureDim(80).build()).setOnlineModelConfig(m).setKeywordsFile(file(d,"keywords.txt")).setKeywordsScore(1.5f).setKeywordsThreshold(0.25f).build());
  stream=spotter.createStream("MUSIC JP"); if(stream==null||stream.getPtr()==0)throw new IllegalStateException("MusicJP keyword registration failed");
 }
 private static String file(File d,String...names)throws Exception{for(String n:names){File f=new File(d,n);if(f.isFile()&&f.length()>0)return f.getAbsolutePath();}throw new FileNotFoundException(names[0]);}
 private File installKws() throws Exception {
  File root=new File(getFilesDir(),"sherpa-kws"), dest=new File(root,KWS);if(new File(dest,"tokens.txt").isFile())return dest;
  if(!root.exists()&&!root.mkdirs())throw new IOException("KWS directory unavailable");
  File archive=new File(root,"model.tar.bz2.part"),stage=new File(root,"staging");delete(stage);download(KWS_URL,archive,180000);stage.mkdirs();
  try(InputStream in=new BZip2CompressorInputStream(new BufferedInputStream(new FileInputStream(archive)));TarArchiveInputStream tar=new TarArchiveInputStream(in)){
   TarArchiveEntry e;byte[] buf=new byte[32768];while((e=tar.getNextTarEntry())!=null){String n=e.getName();if(n.startsWith("/")||n.contains("../"))throw new SecurityException("Unsafe model archive");String p=n.startsWith(KWS+"/")?n.substring(KWS.length()+1):n;if(p.isEmpty())continue;File out=new File(stage,p);if(!out.getCanonicalPath().startsWith(stage.getCanonicalPath()+File.separator))throw new SecurityException("Unsafe model path");if(e.isDirectory())out.mkdirs();else{File parent=out.getParentFile();if(parent!=null)parent.mkdirs();try(FileOutputStream os=new FileOutputStream(out)){int c;while((c=tar.read(buf))!=-1)os.write(buf,0,c);}}}
  }
  file(stage,"tokens.txt");file(stage,"keywords.txt");file(stage,"decoder-epoch-12-avg-2-chunk-16-left-64.onnx");file(stage,"encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx","encoder-epoch-12-avg-2-chunk-16-left-64.onnx");
  delete(dest);if(!stage.renameTo(dest))throw new IOException("KWS model install failed");archive.delete();return dest;
 }
 private void requireMicrophonePermission(){
  if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED)
   throw new SecurityException("Microphone permission is required for voice control.");
 }
 private void startKws() throws Exception {
  if(!active||commandOnly||switching)return;
  requireMicrophonePermission();
  int min=AudioRecord.getMinBufferSize(RATE,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT);if(min<=0)throw new IOException("AudioRecord buffer unavailable");
  AudioRecord a=new AudioRecord(MediaRecorder.AudioSource.MIC,RATE,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT,Math.max(min*2,6400));
  if(a.getState()!=AudioRecord.STATE_INITIALIZED){a.release();throw new IOException("Microphone initialization failed");}
  recorder=a;a.startRecording();capture=new Thread(()->captureLoop(a),"MusicJP-KWS");capture.start();
 }
 private void captureLoop(AudioRecord a){
  short[] pcm=new short[1600];try{while(active&&!switching&&recorder==a){int n=a.read(pcm,0,pcm.length);if(n<=0)continue;float[] x=new float[n];for(int i=0;i<n;i++)x[i]=pcm[i]/32768f;stream.acceptWaveform(x,RATE);while(spotter.isReady(stream)){spotter.decode(stream);String kw=spotter.getResult(stream).getKeyword();if(kw!=null&&!kw.trim().isEmpty()){spotter.reset(stream);switching=true;wake("detected","MusicJP detected; listening for a command");worker.execute(()->{try{releaseCapture();switching=false;startCommand();}catch(Exception e){fail("Vosk startup failed: "+e.getMessage(),e);}});return;}}}}catch(Exception e){if(active&&!switching)worker.execute(()->fail("Wake-word microphone error: "+e.getMessage(),e));}finally{try{a.stop();}catch(Exception ignored){}a.release();if(recorder==a)recorder=null;}
 }
 private void releaseCapture(){AudioRecord a=recorder;recorder=null;if(a!=null){try{a.stop();}catch(Exception ignored){}a.release();}Thread t=capture;capture=null;if(t!=null&&t!=Thread.currentThread())try{t.join(500);}catch(InterruptedException e){Thread.currentThread().interrupt();}}
 private File installVosk() throws Exception {
  File root=new File(getFilesDir(),"vosk"),dest=new File(root,VOSK);if(new File(dest,"am").isDirectory()&&new File(dest,"conf").isDirectory())return dest;
  root.mkdirs();File zip=new File(root,"model.zip.part"),stage=new File(root,"staging");delete(stage);download(VOSK_URL,zip,180000);if(!VOSK_HASH.equals(hash(zip)))throw new SecurityException("Vosk SHA-256 mismatch");stage.mkdirs();
  try(java.util.zip.ZipInputStream in=new java.util.zip.ZipInputStream(new BufferedInputStream(new FileInputStream(zip)))){java.util.zip.ZipEntry e;byte[] b=new byte[32768];while((e=in.getNextEntry())!=null){String n=e.getName();if(n.startsWith("/")||n.contains("../"))throw new SecurityException("Unsafe Vosk archive");String p=n.startsWith(VOSK+"/")?n.substring(VOSK.length()+1):n;if(p.isEmpty())continue;File out=new File(stage,p);if(!out.getCanonicalPath().startsWith(stage.getCanonicalPath()+File.separator))throw new SecurityException("Unsafe Vosk path");if(e.isDirectory())out.mkdirs();else{File par=out.getParentFile();if(par!=null)par.mkdirs();try(FileOutputStream os=new FileOutputStream(out)){int c;while((c=in.read(b))!=-1)os.write(b,0,c);}}in.closeEntry();}}
  if(!new File(stage,"am").isDirectory()||!new File(stage,"conf").isDirectory())throw new IOException("Vosk model incomplete");delete(dest);if(!stage.renameTo(dest))throw new IOException("Vosk model install failed");zip.delete();return dest;
 }
 private void startCommand(){
  if(!active)return;try{requireMicrophonePermission();if(voskModel==null)voskModel=new Model(installVosk().getAbsolutePath());closeSpeech();handled=false;recognizer=new Recognizer(voskModel,RATE);speech=new SpeechService(recognizer,RATE);if(!speech.startListening(this))throw new IOException("Vosk microphone unavailable");deadline=System.currentTimeMillis()+8000;handler.postDelayed(()->{if(active&&speech!=null&&System.currentTimeMillis()>=deadline)finishEmpty();},8500);}catch(Exception e){fail("Command recognition failed: "+e.getMessage(),e);}
 }
 private void finishEmpty(){if(!active||speech==null||handled)return;handled=true;closeSpeech();emit("state","","No command heard",-9999);resumeWake();}
 private void resumeWake(){if(commandOnly){stopListening();return;}try{startKws();}catch(Exception e){fail("Could not resume wake-word listener: "+e.getMessage(),e);}}
 private void acceptResult(String json){if(!active||handled)return;String text=extract(json,"text");if(text.isEmpty())return;handled=true;worker.execute(()->{if(!active)return;closeSpeech();emit("result",commandOnly?text:"MusicJP "+text,"Heard: "+text,-9999);resumeWake();});}
 @Override public void onResult(String h){acceptResult(h);}
 @Override public void onFinalResult(String h){acceptResult(h);}
 @Override public void onPartialResult(String h){String p=extract(h,"partial");if(!p.isEmpty())emit("partial",p,"Hearing speech",-9999);}
 @Override public void onError(Exception e){if(active)worker.execute(()->fail("Microphone recognition failed: "+e.getMessage(),e));}
 @Override public void onTimeout(){}
 private void closeSpeech(){SpeechService s=speech;speech=null;Recognizer r=recognizer;recognizer=null;if(s!=null){try{s.cancel();}catch(Exception ignored){}try{s.shutdown();}catch(Exception ignored){}}if(r!=null)try{r.close();}catch(Exception ignored){}}
 private static String extract(String json,String key){try{return new JSONObject(json).optString(key,"").trim();}catch(Exception e){return "";}}
 private static void download(String url,File out,int timeout)throws Exception{HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();c.setConnectTimeout(20000);c.setReadTimeout(timeout);c.setInstanceFollowRedirects(true);c.setRequestProperty("User-Agent","MusicJP-Android");try{int s=c.getResponseCode();if(s<200||s>=300)throw new IOException("Download HTTP "+s);try(InputStream in=new BufferedInputStream(c.getInputStream());FileOutputStream os=new FileOutputStream(out)){byte[] b=new byte[32768];int n;while((n=in.read(b))!=-1)os.write(b,0,n);os.getFD().sync();}}finally{c.disconnect();}}
 private static String hash(File f)throws Exception{MessageDigest d=MessageDigest.getInstance("SHA-256");try(InputStream in=new FileInputStream(f)){byte[] b=new byte[32768];int n;while((n=in.read(b))!=-1)d.update(b,0,n);}StringBuilder s=new StringBuilder();for(byte b:d.digest())s.append(String.format(Locale.US,"%02x",b&255));return s.toString();}
 private static void delete(File f){if(f==null||!f.exists())return;if(f.isDirectory()){File[] a=f.listFiles();if(a!=null)for(File x:a)delete(x);}f.delete();}
 private void fail(String m,Exception e){Log.e(TAG,m,e);emit("error","",m,-3);wake("error",m);stopListening();}
 private void wake(String e,String m){Intent i=new Intent(ACTION_WAKE_EVENT).setPackage(getPackageName());i.putExtra("event",e);i.putExtra("message",m);sendBroadcast(i);}
 private void emit(String e,String t,String m,int code){Intent i=new Intent(ACTION_EVENT).setPackage(getPackageName());i.putExtra("event",e);i.putExtra("transcript",t);i.putExtra("message",m);i.putExtra("state",e);i.putExtra("errorCode",code);sendBroadcast(i);}
 private void foreground(){if(Build.VERSION.SDK_INT>=26){NotificationManager nm=getSystemService(NotificationManager.class);NotificationChannel ch=new NotificationChannel(CHANNEL,"Voice control (silent)",NotificationManager.IMPORTANCE_MIN);ch.setSound(null,null);ch.enableVibration(false);ch.setShowBadge(false);nm.createNotificationChannel(ch);}Intent open=new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);PendingIntent pi=PendingIntent.getActivity(this,NOTIFICATION,open,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);Intent stop=new Intent(this,VoiceControlService.class).setAction(ACTION_STOP);PendingIntent sp=PendingIntent.getService(this,NOTIFICATION+1,stop,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(this,CHANNEL):new Notification.Builder(this);Notification n=b.setSmallIcon(R.mipmap.ic_launcher).setContentTitle("MusicJP voice control").setContentText("Offline listening is active").setContentIntent(pi).setOngoing(true).setOnlyAlertOnce(true).setDefaults(0).addAction(android.R.drawable.ic_media_pause,"Turn off",sp).build();if(Build.VERSION.SDK_INT>=29)startForeground(NOTIFICATION,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);else startForeground(NOTIFICATION,n);}
 private void stopListening(){active=false;switching=true;handler.removeCallbacksAndMessages(null);releaseCapture();closeSpeech();if(stream!=null){try{stream.release();}catch(Exception ignored){}stream=null;}if(spotter!=null){try{spotter.release();}catch(Exception ignored){}spotter=null;}if(voskModel!=null){try{voskModel.close();}catch(Exception ignored){}voskModel=null;}stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();}
 @Override public void onDestroy(){stopListening();worker.shutdown();super.onDestroy();}
 @Override public IBinder onBind(Intent i){return null;}
}