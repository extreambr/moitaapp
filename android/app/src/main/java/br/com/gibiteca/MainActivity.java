package br.com.gibiteca;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Casca do app: mostra o leitor (assets/app) e entrega a ele os arquivos abertos em outros apps. */
public class MainActivity extends Activity {
    // Endereço interno: nunca vai à rede, é respondido por shouldInterceptRequest.
    private static final String HOST = "app.gibiteca.local";
    private static final int ESCOLHER = 1, MUDAR_PASTA = 2, SALVAR = 3, LIBERAR = 4;
    private static final String ARMAZENAMENTO = "com.android.externalstorage.documents";
    private static final Map<String, String> TIPOS = new HashMap<>();
    static {
        TIPOS.put("html", "text/html"); TIPOS.put("js", "text/javascript"); TIPOS.put("css", "text/css");
        TIPOS.put("svg", "image/svg+xml"); TIPOS.put("png", "image/png"); TIPOS.put("jpg", "image/jpeg");
        TIPOS.put("woff2", "font/woff2"); TIPOS.put("wasm", "application/wasm"); TIPOS.put("webmanifest", "application/manifest+json");
    }

    private WebView web;
    private ValueCallback<Uri[]> escolha;
    private boolean pronto = false;
    private final List<String[]> pendentes = new ArrayList<>(); // {nome, id}
    private final List<String> entregues = new ArrayList<>();
    private int contador = 0;

    @Override
    protected void onCreate(Bundle salvo) {
        super.onCreate(salvo);
        limparRecebidos();
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setTextZoom(100);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW); // site do admin pode estar sem https
        web.addJavascriptInterface(new Ponte(), "AppAndroid");
        web.setWebViewClient(new Cliente());
        web.setWebChromeClient(new Escolhedor());
        web.loadUrl("https://" + HOST + "/index.html");
        if (salvo == null) receber(getIntent());
    }

    @Override
    protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); receber(i); }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }

    @Override
    protected void onDestroy() { sumir(); web.destroy(); super.onDestroy(); }

    @Override
    protected void onStart() { super.onStart(); aparecer(); }

    @Override
    protected void onStop() { sumir(); super.onStop(); }

    /* ---------- páginas do app ---------- */
    private class Cliente extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            String c = u.getPath() == null ? "" : u.getPath();
            try {
                if (c.startsWith("/recebido/")) {
                    String id = c.substring(10);
                    if (!id.matches("\\d+")) return naoAchei();
                    return resposta("application/octet-stream", new FileInputStream(new File(pasta(), id)));
                }
                if (c.equals("/")) c = "/index.html";
                String tipo = TIPOS.get(c.substring(c.lastIndexOf('.') + 1));
                return resposta(tipo == null ? "application/octet-stream" : tipo, getAssets().open("app" + c));
            } catch (IOException e) { return naoAchei(); }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (HOST.equals(u.getHost())) return false;
            String e = u.getScheme();
            if ("https".equals(e) || "http".equals(e)) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } // t.me abre direto no Telegram
                catch (ActivityNotFoundException x) { avisar("Nenhum app abre esse link"); }
            }
            return true;
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            recreate(); // faltou memória: recarrega em vez de fechar o app
            return true;
        }
    }

    private static WebResourceResponse resposta(String tipo, InputStream dados) {
        boolean texto = tipo.startsWith("text/") || tipo.contains("json") || tipo.contains("svg");
        return new WebResourceResponse(tipo, texto ? "utf-8" : null, dados);
    }

    private static WebResourceResponse naoAchei() {
        WebResourceResponse r = resposta("text/plain", new ByteArrayInputStream(new byte[0]));
        r.setStatusCodeAndReasonPhrase(404, "Not Found");
        return r;
    }

    /* ---------- botão "Abrir arquivo" ---------- */
    private class Escolhedor extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (escolha != null) escolha.onReceiveValue(null);
            escolha = cb;
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            Uri inicio = pastaInicial();
            if (inicio != null) i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, inicio); // se não existir, o Android abre a última usada
            try { startActivityForResult(i, ESCOLHER); }
            catch (ActivityNotFoundException e) { escolha = null; avisar("Nenhum gerenciador de arquivos encontrado"); return false; }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int pedido, int resultado, Intent d) {
        super.onActivityResult(pedido, resultado, d);
        if (pedido == LIBERAR) { if (getPackageManager().canRequestPackageInstalls()) instalar(); else atualizacao("semPermissao"); return; }
        if (pedido == SALVAR) { gravarTexto(resultado == RESULT_OK && d != null ? d.getData() : null); return; }
        if (pedido == MUDAR_PASTA) {
            Uri t = resultado == RESULT_OK && d != null ? d.getData() : null;
            if (t != null) {
                guardarAcesso(t, d.getFlags());
                String id = DocumentsContract.getTreeDocumentId(t);
                String nome = id.substring(Math.max(id.lastIndexOf('/'), id.lastIndexOf(':')) + 1);
                if (id.equals("primary:Download/Telegram")) ajustes().edit().putString("modo", "telegram").apply();
                else ajustes().edit().putString("modo", "outra").putString("nome", nome.isEmpty() ? "Armazenamento" : nome)
                    .putString("uri", DocumentsContract.buildDocumentUri(t.getAuthority(), id).toString()).apply();
            }
            web.evaluateJavascript("window.pastaMudou&&pastaMudou()", null);
            return;
        }
        if (pedido != ESCOLHER || escolha == null) return;
        List<Uri> us = resultado == RESULT_OK && d != null ? uris(d) : new ArrayList<Uri>();
        escolha.onReceiveValue(us.isEmpty() ? null : us.toArray(new Uri[0]));
        escolha = null;
    }

    /* ---------- salvar o backup onde a pessoa escolher ---------- */
    private String textoASalvar;

    private void gravarTexto(final Uri u) {
        final String t = textoASalvar;
        textoASalvar = null;
        if (u == null || t == null) { chamar("window.textoSalvo&&textoSalvo('" + (u == null ? "cancelado" : "erro") + "')"); return; }
        new Thread(() -> {
            String r = "ok";
            try (OutputStream o = getContentResolver().openOutputStream(u)) {
                if (o == null) throw new IOException("vazio");
                o.write(t.getBytes("UTF-8"));
            } catch (IOException | SecurityException e) { r = "erro"; }
            chamar("window.textoSalvo&&textoSalvo('" + r + "')");
        }).start();
    }

    private static List<Uri> uris(Intent d) {
        List<Uri> us = new ArrayList<>();
        ClipData c = d.getClipData();
        if (c != null) for (int k = 0; k < c.getItemCount(); k++) if (c.getItemAt(k).getUri() != null) us.add(c.getItemAt(k).getUri());
        if (us.isEmpty() && d.getData() != null) us.add(d.getData());
        return us;
    }

    /* ---------- pasta em que o "Abrir arquivo" começa ---------- */
    private SharedPreferences ajustes() { return getSharedPreferences("pasta", MODE_PRIVATE); }

    private Uri pastaInicial() {
        String modo = ajustes().getString("modo", "telegram");
        if ("outra".equals(modo)) { String u = ajustes().getString("uri", null); return u == null ? null : Uri.parse(u); }
        if ("downloads".equals(modo)) return DocumentsContract.buildDocumentUri(ARMAZENAMENTO, "primary:Download");
        if ("ultima".equals(modo)) return null;
        // o Telegram atual salva em Download/Telegram; versões antigas, em Telegram/Telegram Documents
        File raiz = Environment.getExternalStorageDirectory();
        boolean antiga = !new File(raiz, "Download/Telegram").isDirectory() && new File(raiz, "Telegram/Telegram Documents").isDirectory();
        return DocumentsContract.buildDocumentUri(ARMAZENAMENTO, antiga ? "primary:Telegram/Telegram Documents" : "primary:Download/Telegram");
    }

    /* ---------- reconhecer o que já foi baixado ---------- */
    private static final int LER = Intent.FLAG_GRANT_READ_URI_PERMISSION, ALTERAR = Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    private void guardarAcesso(Uri t, int dadas) { // só da pasta que a pessoa escolheu; alterar serve apenas para excluir a pedido dela
        try {
            getContentResolver().takePersistableUriPermission(t, dadas & (LER | ALTERAR));
            String antes = ajustes().getString("arvore", null);
            ajustes().edit().putString("arvore", t.toString()).apply();
            if (antes != null && !antes.equals(t.toString())) soltarAcesso(Uri.parse(antes));
        } catch (SecurityException e) { /* segue sem reconhecer */ }
    }

    private void soltarAcesso(Uri t) {
        for (UriPermission p : getContentResolver().getPersistedUriPermissions())
            if (p.getUri().equals(t)) getContentResolver().releasePersistableUriPermission(t, (p.isReadPermission() ? LER : 0) | (p.isWritePermission() ? ALTERAR : 0));
    }

    private boolean podeAlterar() {
        String a = ajustes().getString("arvore", null);
        if (a != null) for (UriPermission p : getContentResolver().getPersistedUriPermissions())
            if (p.isWritePermission() && p.getUri().toString().equals(a)) return true;
        return false;
    }

    /** Exclui da pasta autorizada. Confere nome e tamanho na hora, para nunca apagar outro arquivo. */
    private boolean excluir(String id, String nome, long tamanho) {
        Uri u = DocumentsContract.buildDocumentUriUsingTree(Uri.parse(ajustes().getString("arvore", "")), id);
        String[] cols = {DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_SIZE};
        try (Cursor c = getContentResolver().query(u, cols, null, null, null)) {
            if (c == null || !c.moveToFirst() || !nome.equals(c.getString(0)) || c.getLong(1) != tamanho) return false;
            return DocumentsContract.deleteDocument(getContentResolver(), u);
        } catch (IOException | RuntimeException e) { return false; }
    }

    private void escolherPasta() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.addFlags(LER | ALTERAR | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        Uri inicio = pastaInicial();
        if (inicio != null) i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, inicio);
        try { startActivityForResult(i, MUDAR_PASTA); }
        catch (ActivityNotFoundException e) { avisar("Nenhum gerenciador de arquivos encontrado"); }
    }

    /** Quadrinhos da pasta autorizada em JSON, ou "null" se ainda não há acesso. */
    private String lerPasta() {
        String a = ajustes().getString("arvore", null);
        if (a == null) return "null";
        Uri t = Uri.parse(a);
        JSONArray l = new JSONArray();
        String[] cols = {DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_SIZE};
        try (Cursor c = getContentResolver().query(DocumentsContract.buildChildDocumentsUriUsingTree(t, DocumentsContract.getTreeDocumentId(t)), cols, null, null, null)) {
            if (c == null) return "null";
            while (c.moveToNext()) {
                String nome = c.getString(1);
                if (nome == null || !nome.toLowerCase(Locale.ROOT).matches("(?s).*\\.(pdf|cbr|cbz|zip|rar)")) continue;
                l.put(new JSONObject().put("id", c.getString(0)).put("name", nome).put("size", c.getLong(2)));
            }
        } catch (RuntimeException | org.json.JSONException e) { return "null"; } // acesso retirado ou pasta apagada
        return l.toString();
    }

    /* ---------- arquivos vindos do Telegram e de outros apps ---------- */
    @SuppressWarnings("deprecation")
    private void receber(Intent i) {
        if (i == null || i.getAction() == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        final List<Uri> us = new ArrayList<>();
        if (Intent.ACTION_VIEW.equals(i.getAction()) && i.getData() != null) us.add(i.getData());
        else if (Intent.ACTION_SEND.equals(i.getAction())) { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) us.add(u); }
        else if (Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) { ArrayList<Uri> l = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (l != null) us.addAll(l); }
        if (!us.isEmpty()) copiar(us);
    }

    private void copiar(final List<Uri> us) {
        avisar("Recebendo arquivo…");
        new Thread(() -> {
            for (Uri u : us) {
                if (!"content".equals(u.getScheme())) continue;
                final String id;
                synchronized (this) { id = String.valueOf(++contador); }
                try (InputStream de = getContentResolver().openInputStream(u); OutputStream para = new FileOutputStream(new File(pasta(), id))) {
                    if (de == null) throw new IOException("vazio");
                    byte[] b = new byte[65536]; int n;
                    while ((n = de.read(b)) > 0) para.write(b, 0, n);
                    final String nome = nomeDe(u);
                    runOnUiThread(() -> { pendentes.add(new String[]{nome, id}); entregar(); });
                } catch (IOException | SecurityException e) { runOnUiThread(() -> avisar("Não consegui receber o arquivo")); }
            }
        }).start();
    }

    private String nomeDe(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (RuntimeException e) { /* usa o fim do endereço */ }
        String f = u.getLastPathSegment();
        return f == null ? "Quadrinho" : f.substring(f.lastIndexOf('/') + 1);
    }

    private void entregar() {
        if (!pronto || pendentes.isEmpty()) return;
        JSONArray l = new JSONArray();
        try {
            for (String[] p : pendentes) { l.put(new JSONObject().put("nome", p[0]).put("url", "https://" + HOST + "/recebido/" + p[1])); entregues.add(p[1]); }
        } catch (org.json.JSONException e) { return; }
        pendentes.clear();
        web.evaluateJavascript("receberDoAndroid(" + l + ")", null);
    }

    private File pasta() { File p = new File(getCacheDir(), "recebidos"); p.mkdirs(); return p; }
    private void limparRecebidos() { File[] fs = pasta().listFiles(); if (fs != null) for (File f : fs) f.delete(); }
    private void avisar(String t) { Toast.makeText(this, t, Toast.LENGTH_SHORT).show(); }

    private volatile boolean enviando;
    private File arquivoDoEnvio() { return new File(getCacheDir(), "envio"); }
    private void chamar(String js) { runOnUiThread(() -> web.evaluateJavascript(js, null)); }
    private void avisoDoEnvio(String t) { chamar("window.envioAviso&&envioAviso(" + JSONObject.quote(t) + ")"); }
    private void fimDoEnvio(boolean ok, String t) { chamar("window.envioFim&&envioFim(" + ok + "," + JSONObject.quote(t) + ")"); }

    /* ---------- atualização do app ---------- */
    private volatile Atualizador.Nova nova;
    private volatile boolean baixando;
    private File apkNovo() { return new File(getCacheDir(), "Gibimania.apk"); }
    private void atualizacao(String estado) { chamar("window.atualizacao&&atualizacao('" + estado + "')"); }

    private void instalar() {
        new Thread(() -> {
            try { atualizacao("confirmar"); Instalacao.pedir(this, apkNovo()); }
            catch (IOException | RuntimeException e) { atualizacao("erroInstalar"); }
        }).start();
    }

    /* ---------- receber de outro Gibimania: só com a opção ligada e o app aberto ---------- */
    private Receptor receptor;
    private WifiManager.MulticastLock escuta;
    private AlertDialog pergunta;

    private SharedPreferences rede() { return getSharedPreferences("receber", MODE_PRIVATE); }

    private String identidade() {
        String id = rede().getString("id", null);
        if (id == null) { id = UUID.randomUUID().toString(); rede().edit().putString("id", id).apply(); }
        return id;
    }
    private static String nomeDoAparelho() {
        String m = Build.MANUFACTURER, n = Build.MODEL;
        return n.toLowerCase(Locale.ROOT).startsWith(m.toLowerCase(Locale.ROOT)) ? n : m.substring(0, 1).toUpperCase(Locale.ROOT) + m.substring(1) + " " + n;
    }

    private void aparecer() {
        if (receptor != null || !rede().getBoolean("ligado", false)) return;
        try {
            receptor = new Receptor(identidade(), nomeDoAparelho(), Vizinho.PORTA, new Entrada());
            WifiManager w = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
            if (w != null) { escuta = w.createMulticastLock("gibimania"); escuta.setReferenceCounted(false); escuta.acquire(); } // sem isto o Wi-Fi descarta a procura
        } catch (IOException | RuntimeException e) { sumir(); avisar("Não consegui ficar visível para outros dispositivos"); }
    }

    private void sumir() {
        if (receptor != null) { receptor.desligar(); receptor = null; }
        if (escuta != null) { if (escuta.isHeld()) escuta.release(); escuta = null; }
        if (pergunta != null) { pergunta.dismiss(); pergunta = null; }
    }

    private class Entrada implements Receptor.Dono {
        @Override
        public String pedir(final String nome) {
            final String[] r = {null};
            final CountDownLatch feito = new CountDownLatch(1);
            runOnUiThread(() -> {
                if (isFinishing() || receptor == null) { feito.countDown(); return; }
                pergunta = new AlertDialog.Builder(MainActivity.this).setTitle("Vincular dispositivo?")
                    .setMessage(nome + " quer enviar quadrinhos para este aparelho. Aceitando, ele não precisa perguntar de novo.")
                    .setPositiveButton("Aceitar", (d, b) -> r[0] = UUID.randomUUID().toString() + UUID.randomUUID())
                    .setNegativeButton("Recusar", (d, b) -> r[0] = "")
                    .setOnDismissListener((d) -> feito.countDown()).create();
                pergunta.setCanceledOnTouchOutside(false);
                pergunta.show();
            });
            try { if (!feito.await(60, TimeUnit.SECONDS)) runOnUiThread(() -> { if (pergunta != null) pergunta.dismiss(); }); }
            catch (InterruptedException e) { return null; }
            final String chave = r[0];
            if (chave != null && !chave.isEmpty()) synchronized (MainActivity.this) {
                Set<String> s = new HashSet<>(rede().getStringSet("vinculados", new HashSet<String>()));
                s.add(chave);
                rede().edit().putStringSet("vinculados", s).apply();
            }
            return chave;
        }

        @Override
        public boolean confere(String chave) { return rede().getStringSet("vinculados", new HashSet<String>()).contains(chave); }

        @Override
        public File novoArquivo() { synchronized (MainActivity.this) { return new File(MainActivity.this.pasta(), String.valueOf(++contador)); } }

        @Override
        public void andamento(String nome, int porcento) {
            runOnUiThread(() -> web.setKeepScreenOn(porcento >= 0 && porcento < 100));
            chamar("window.recebendo&&recebendo(" + JSONObject.quote(nome) + "," + porcento + ")");
        }

        @Override
        public void chegou(File f, String nome) {
            chamar("window.chegouQuadrinho&&chegouQuadrinho(" + JSONObject.quote(nome) + "," + JSONObject.quote(f.getName()) + ")");
        }
    }

    /* ---------- o que o app web chama ---------- */
    private class Ponte {
        @JavascriptInterface
        public String pasta() { return ajustes().getString("modo", "telegram") + "|" + ajustes().getString("nome", ""); }

        @JavascriptInterface
        public void definirPasta(String modo) { // telegram, downloads, ultima, escolhida (a que já foi escolhida) ou outra (abre o seletor)
            if (!"outra".equals(modo)) { ajustes().edit().putString("modo", "escolhida".equals(modo) ? "outra" : modo).apply(); return; }
            runOnUiThread(() -> escolherPasta());
        }

        @JavascriptInterface
        public void listarPasta() {
            new Thread(() -> {
                final String l = lerPasta();
                runOnUiThread(() -> web.evaluateJavascript("window.pastaLida&&pastaLida(" + l + ")", null));
            }).start();
        }

        @JavascriptInterface
        public boolean podeExcluir() { return podeAlterar(); }

        @JavascriptInterface
        public void excluirDaPasta(String lista) { // [{id, name, size}]
            new Thread(() -> {
                int ok = 0, total = 0;
                try {
                    JSONArray l = new JSONArray(lista);
                    total = l.length();
                    for (int k = 0; k < total; k++) { JSONObject o = l.getJSONObject(k); if (excluir(o.getString("id"), o.getString("name"), o.getLong("size"))) ok++; }
                } catch (org.json.JSONException e) { /* conta como não excluído */ }
                final String r = ok + "," + total;
                runOnUiThread(() -> web.evaluateJavascript("window.excluidos&&excluidos(" + r + ")", null));
            }).start();
        }

        @JavascriptInterface
        public void abrirDaPasta(String id) {
            String a = ajustes().getString("arvore", null);
            if (a == null) return;
            final List<Uri> us = new ArrayList<>();
            us.add(DocumentsContract.buildDocumentUriUsingTree(Uri.parse(a), id));
            runOnUiThread(() -> copiar(us));
        }

        @JavascriptInterface
        public void salvarTexto(final String nome, final String texto) {
            runOnUiThread(() -> {
                textoASalvar = texto;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, nome);
                try { startActivityForResult(i, SALVAR); }
                catch (ActivityNotFoundException e) { textoASalvar = null; avisar("Nenhum gerenciador de arquivos encontrado"); }
            });
        }

        @JavascriptInterface
        public boolean recebeLigado() { return rede().getBoolean("ligado", false); }

        @JavascriptInterface
        public void ligarRecebe(boolean sim) {
            rede().edit().putBoolean("ligado", sim).apply();
            runOnUiThread(() -> { if (sim) aparecer(); else sumir(); });
        }

        @JavascriptInterface
        public String meuNome() { return nomeDoAparelho(); }

        @JavascriptInterface
        public void soltarRecebido(String id) { if (id != null && id.matches("\\d+")) new File(MainActivity.this.pasta(), id).delete(); }

        /* ----- enviar para outro Gibimania (Android ou iPad) aberto na mesma rede ----- */
        @JavascriptInterface
        public void procurarAparelhos() {
            new Thread(() -> {
                JSONArray l = new JSONArray();
                try {
                    for (Vizinho.Aparelho a : Vizinho.procurar(Vizinho.PORTA, 2000)) if (!a.id.equals(identidade())) // não mostra este mesmo aparelho
                        l.put(new JSONObject().put("id", a.id).put("nome", a.nome).put("ip", a.ip).put("porta", a.porta));
                } catch (IOException | org.json.JSONException e) { /* lista vazia */ }
                chamar("window.aparelhosAchados&&aparelhosAchados(" + l + ")");
            }).start();
        }

        // o app entrega o quadrinho em pedaços (base64), porque ele está guardado dentro da página
        @JavascriptInterface
        public boolean comecarArquivo() { arquivoDoEnvio().delete(); return true; }

        @JavascriptInterface
        public boolean pedacoDoArquivo(String b64) {
            try (OutputStream o = new FileOutputStream(arquivoDoEnvio(), true)) { o.write(Base64.decode(b64, Base64.DEFAULT)); return true; }
            catch (IOException | IllegalArgumentException e) { return false; }
        }

        @JavascriptInterface
        public void enviarArquivo(String id, String ip, int porta, String nome) {
            if (enviando) { fimDoEnvio(false, "Já há um envio em andamento"); return; }
            enviando = true;
            runOnUiThread(() -> getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON));
            new Thread(() -> {
                SharedPreferences v = getSharedPreferences("vinculos", MODE_PRIVATE);
                try {
                    for (int vez = 0; ; vez++) {
                        String chave = v.getString(id, null);
                        if (chave == null) {
                            avisoDoEnvio("Toque em \"Aceitar\" no outro dispositivo…");
                            chave = Vizinho.parear(ip, porta, nomeDoAparelho());
                            v.edit().putString(id, chave).apply();
                        }
                        final int[] ultimo = {-1};
                        try {
                            Vizinho.enviar(ip, porta, chave, arquivoDoEnvio(), nome, (feito, total) -> {
                                int pc = (int) (feito * 100 / Math.max(total, 1));
                                if (pc != ultimo[0]) { ultimo[0] = pc; avisoDoEnvio("Enviando… " + pc + "%"); }
                            });
                            fimDoEnvio(true, "Enviado");
                            break;
                        } catch (Vizinho.Recusa r) {
                            if (r.codigo != 403 || vez > 0) throw r;
                            v.edit().remove(id).apply(); // vínculo desfeito no outro aparelho: pede de novo
                        }
                    }
                } catch (Vizinho.Recusa r) {
                    fimDoEnvio(false, r.codigo == 403 ? "O outro dispositivo recusou" : r.codigo == 408 ? "Ninguém tocou em Aceitar no outro dispositivo" : "O outro dispositivo não recebeu: " + r.getMessage());
                } catch (IOException e) { fimDoEnvio(false, "A conexão caiu. Deixe o Gibimania aberto no outro dispositivo e tente de novo."); }
                finally {
                    arquivoDoEnvio().delete(); enviando = false;
                    runOnUiThread(() -> getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON));
                }
            }).start();
        }

        @JavascriptInterface
        public void procurarAtualizacao() {
            new Thread(() -> {
                try { nova = Atualizador.buscar(Atualizador.ORIGEM); chamar("window.atualizacao&&atualizacao('achou'," + nova.json + ")"); }
                catch (IOException | RuntimeException e) { atualizacao("erro"); }
            }).start();
        }

        @JavascriptInterface
        public void baixarAtualizacao() {
            final Atualizador.Nova v = nova;
            if (v == null) { atualizacao("erroBaixar"); return; }
            synchronized (MainActivity.this) { if (baixando) return; baixando = true; }
            new Thread(() -> {
                String r = "pronta";
                try { Atualizador.baixar(Atualizador.ORIGEM, v, apkNovo(), (pc) -> chamar("window.atualizacao&&atualizacao('baixando'," + pc + ")")); }
                catch (IOException | RuntimeException e) { r = "erroBaixar"; }
                baixando = false; atualizacao(r);
            }).start();
        }

        @JavascriptInterface
        public void instalarAtualizacao() {
            runOnUiThread(() -> {
                if (getPackageManager().canRequestPackageInstalls()) { instalar(); return; }
                avisar("Ative a permissão para o Gibimania e volte");
                try { startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())), LIBERAR); }
                catch (ActivityNotFoundException e) { instalar(); }
            });
        }

        @JavascriptInterface
        public void pronto() { runOnUiThread(() -> { pronto = true; entregar(); }); }

        @JavascriptInterface
        public void recebido() { runOnUiThread(() -> { for (String id : entregues) new File(pasta(), id).delete(); entregues.clear(); }); }

        @JavascriptInterface
        public void vibrar() { runOnUiThread(() -> web.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)); }

        @JavascriptInterface
        public void manterAcesa(boolean sim) { runOnUiThread(() -> web.setKeepScreenOn(sim)); } // enquanto prepara um quadrinho

        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public void tela(boolean lendo) { // leitura em tela cheia, sem apagar
            runOnUiThread(() -> {
                if (lendo) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                getWindow().getDecorView().setSystemUiVisibility(lendo
                    ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
            });
        }
    }
}
