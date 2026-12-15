package com.oswaldo.recordatorios;

import android.app.Dialog;
import android.content.Intent;
import android.net.Uri;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.widget.Button;
import android.widget.LinearLayout;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Collections;
import java.util.Locale;

@CapacitorPlugin(name="LunaConnect")
public class LunaConnectPlugin extends Plugin {
    private static final String ORIGIN="https://luna-connect-osw.brave-sloth-6963.chatgpt.site";
    private static final String INBOX=ORIGIN+"/mobile";
    private final Handler main=new Handler(Looper.getMainLooper());
    private WebView page;
    private Dialog dialog;
    private PluginCall pending;
    private String shared;
    private final Runnable timeout=()->finish(null,"No llegó respuesta. Prueba Vincular o usa Compartir desde el navegador.");

    @Override public void load(){receive(getActivity().getIntent());}
    @Override protected void handleOnNewIntent(Intent intent){receive(intent);}
    private synchronized void receive(Intent intent){
        if(intent==null||!Intent.ACTION_SEND.equals(intent.getAction())||!"text/plain".equals(intent.getType()))return;
        String text=intent.getStringExtra(Intent.EXTRA_TEXT);
        if(text==null||text.length()>150000||!text.startsWith("{\"format\":\"luna-connect/1\","))return;
        shared=text;
        intent.removeExtra(Intent.EXTRA_TEXT);
        notifyListeners("incoming",new JSObject());
    }
    @PluginMethod public synchronized void takeShare(PluginCall call){
        JSObject out=new JSObject();
        if(shared!=null){out.put("text",shared);shared=null;}
        call.resolve(out);
    }
    private boolean allowed(Uri uri){
        if(!"https".equals(uri.getScheme())||uri.getUserInfo()!=null||(uri.getPort()!=-1&&uri.getPort()!=443)||uri.getHost()==null)return false;
        String h=uri.getHost().toLowerCase(Locale.ROOT);
        return h.equals(Uri.parse(ORIGIN).getHost())||h.equals("chatgpt.com")||h.endsWith(".chatgpt.com")
            ||h.equals("openai.com")||h.endsWith(".openai.com")||h.equals("accounts.google.com")
            ||h.equals("login.microsoftonline.com")||h.equals("login.live.com")||h.equals("appleid.apple.com");
    }
    @PluginMethod public void sync(PluginCall call){
        main.post(()->{
            if(pending!=null){call.reject("Ya hay una consulta en curso.");return;}
            if(!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)){
                call.reject("Actualiza Android System WebView o usa Compartir.");return;
            }
            pending=call;
            boolean visible=Boolean.TRUE.equals(call.getBoolean("interactive",false));
            try{
                WebView view=new WebView(getActivity());
                page=view;
                view.getSettings().setJavaScriptEnabled(true);
                view.getSettings().setDomStorageEnabled(true);
                view.getSettings().setAllowFileAccess(false);
                view.getSettings().setAllowContentAccess(false);
                view.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
                view.setWebViewClient(new WebViewClient(){
                    @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest request){
                        if(!request.isForMainFrame())return false;
                        return !allowed(request.getUrl())||(!visible&&!request.getUrl().toString().equals(INBOX));
                    }
                    @Override public void onPageFinished(WebView v,String url){
                        if(page==v&&!visible&&!INBOX.equals(url))finish(null,"Vuelve a vincular tu cuenta.");
                    }
                });
                WebViewCompat.addWebMessageListener(view,"LunaInbox",Collections.singleton(ORIGIN),
                    (v,msg,origin,top,reply)->{
                        if(!top||v!=page||!INBOX.equals(v.getUrl()))return;
                        String data=msg.getData();
                        if(data==null||data.length()>1500000||data.equals("error"))finish(null,"No se pudo leer la bandeja. Vuelve a vincular tu cuenta.");
                        else finish(data,null);
                    });
                if(visible){
                    dialog=new Dialog(getActivity(),android.R.style.Theme_Material_Light_NoActionBar);
                    dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                    LinearLayout panel=new LinearLayout(getActivity());panel.setOrientation(LinearLayout.VERTICAL);
                    Button close=new Button(getActivity());close.setText("Cerrar · Luna Connect");
                    close.setOnClickListener(v->finish(null,"Vinculación cancelada."));
                    panel.addView(close);panel.addView(view,new LinearLayout.LayoutParams(-1,0,1));
                    dialog.setContentView(panel);dialog.setOnCancelListener(d->finish(null,"Vinculación cancelada."));dialog.show();
                }else{
                    getActivity().addContentView(view,new ViewGroup.LayoutParams(1,1));
                    view.setAlpha(0f);view.setFocusable(false);view.setClickable(false);
                }
                main.postDelayed(timeout,visible?180000:20000);
                view.loadUrl(INBOX);
            }catch(Exception e){finish(null,"No se pudo abrir Luna Connect.");}
        });
    }
    private void finish(String data,String error){
        main.removeCallbacks(timeout);
        PluginCall call=pending;pending=null;
        WebView v=page;page=null;
        if(dialog!=null){dialog.dismiss();dialog=null;}
        if(v!=null){
            if(v.getParent() instanceof ViewGroup)((ViewGroup)v.getParent()).removeView(v);
            v.stopLoading();v.destroy();
        }
        if(call==null)return;
        if(data==null)call.reject(error);
        else {JSObject result=new JSObject();result.put("text",data);call.resolve(result);}
    }
    @Override protected void handleOnStop(){if(pending!=null)finish(null,"Consulta pausada. Vuelve a intentarlo.");}
    @Override protected void handleOnDestroy(){main.post(()->finish(null,"Se cerró Luna."));}
}
