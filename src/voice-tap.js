// A silent branch of the microphone graph; MediaRecorder still owns the final audio.
class LunaVoiceTap extends AudioWorkletProcessor {
  buffer=new Float32Array(4096);
  position=0;
  process(inputs){
    const samples=inputs[0]?.[0];
    if(!samples)return true;
    if(samples.length>this.buffer.length-this.position){
      const data=this.buffer.slice(0,this.position);
      this.port.postMessage(data,[data.buffer]);
      this.position=0;
      if(samples.length>this.buffer.length){this.port.postMessage(samples);return true;}
    }
    this.buffer.set(samples,this.position);
    this.position+=samples.length;
    if(this.position===this.buffer.length){
      const data=this.buffer.slice(0,this.position);
      this.port.postMessage(data,[data.buffer]);
      this.position=0;
    }
    return true;
  }
}
registerProcessor('luna-voice-tap',LunaVoiceTap);
