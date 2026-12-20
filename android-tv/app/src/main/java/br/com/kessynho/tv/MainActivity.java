package br.com.kessynho.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.util.Locale;

/**
 * App da Barbearia para Android TV: abre a tela da TV do site em tela cheia.
 * O controle remoto vai direto para a página (setas, OK, teclas coloridas e de música),
 * sem a setinha de mouse que o navegador da TV mostra. A voz da chamada usa a voz do aparelho.
 */
public class MainActivity extends Activity {
    private static final String URL = "https://barbearia-kessynho.vercel.app/tv";

    private WebView web;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private long lastBack = 0;
    private final Handler handler = new Handler(Looper.getMainLooper());

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        web.setBackgroundColor(0xFF0B1220);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // música e aviso tocam sem precisar tocar na tela
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setUserAgentString(s.getUserAgentString() + " KessynhoTV/1");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Voice(), "AndroidTTS");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                // Sem internet: tenta de novo sozinho.
                if (req.isForMainFrame()) handler.postDelayed(() -> web.loadUrl(URL), 5000);
            }
        });

        setContentView(web);
        hideBars();
        web.loadUrl(URL);
        web.requestFocus();

        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                int r = tts.setLanguage(new Locale("pt", "BR"));
                if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) tts.setLanguage(new Locale("pt"));
                tts.setSpeechRate(0.95f);
                ttsReady = true;
            }
        });
    }

    /** Voz da chamada: "Senha 586, João. Sua vez." falado duas vezes. */
    private class Voice {
        @JavascriptInterface
        public void speak(String text) {
            if (!ttsReady || text == null) return;
            handler.post(() -> {
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "chamada1");
                tts.playSilentUtterance(600, TextToSpeech.QUEUE_ADD, "pausa");
                tts.speak(text, TextToSpeech.QUEUE_ADD, null, "chamada2");
            });
        }
    }

    /** Manda uma tecla para a página, no elemento com foco (o React recebe pelo caminho normal). */
    private void sendKey(String key, int code) {
        String js = "(function(){var e=new KeyboardEvent('keydown',{key:'" + key + "',keyCode:" + code
                + ",which:" + code + ",bubbles:true,cancelable:true});"
                + "(document.activeElement||document.body).dispatchEvent(e);})()";
        web.evaluateJavascript(js, null);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int k = event.getKeyCode();
        boolean down = event.getAction() == KeyEvent.ACTION_DOWN;
        String key = null;
        int code = 0;
        switch (k) {
            case KeyEvent.KEYCODE_PROG_RED: key = "ColorF0Red"; code = 403; break;
            case KeyEvent.KEYCODE_PROG_GREEN: key = "ColorF1Green"; code = 404; break;
            case KeyEvent.KEYCODE_PROG_YELLOW: key = "ColorF2Yellow"; code = 405; break;
            case KeyEvent.KEYCODE_PROG_BLUE: key = "ColorF3Blue"; code = 406; break;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: key = "MediaPlayPause"; code = 179; break;
            case KeyEvent.KEYCODE_MEDIA_PLAY: key = "MediaPlay"; code = 415; break;
            case KeyEvent.KEYCODE_MEDIA_PAUSE: key = "MediaPause"; code = 19; break;
            case KeyEvent.KEYCODE_MEDIA_NEXT: key = "MediaTrackNext"; code = 176; break;
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS: key = "MediaTrackPrevious"; code = 177; break;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: key = "MediaFastForward"; code = 417; break;
            case KeyEvent.KEYCODE_MEDIA_REWIND: key = "MediaRewind"; code = 412; break;
            case KeyEvent.KEYCODE_BACK:
            case KeyEvent.KEYCODE_ESCAPE:
                if (down && event.getRepeatCount() == 0) {
                    // Voltar fecha a pesquisa de música; apertando duas vezes seguidas, sai do app.
                    long now = System.currentTimeMillis();
                    if (now - lastBack < 1800) {
                        finish();
                    } else {
                        lastBack = now;
                        sendKey("Escape", 27);
                        Toast.makeText(this, "Aperte Voltar de novo para sair", Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            default: break;
        }
        if (key != null) {
            if (down && event.getRepeatCount() == 0) sendKey(key, code);
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private void hideBars() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override
    protected void onResume() {
        super.onResume();
        hideBars();
        web.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (tts != null) tts.shutdown();
        web.destroy();
        super.onDestroy();
    }
}
