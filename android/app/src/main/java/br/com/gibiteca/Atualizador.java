package br.com.gibiteca;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** Procura e baixa a versão nova do app. O endereço é fixo e o arquivo só vale se bater com a conferência publicada junto. */
final class Atualizador {
    static final String ORIGEM = "https://github.com/extreambr/moitaapp/releases/download/apk-latest/";
    private static final long MAIOR = 200L << 20;

    interface Andamento { void em(int porcento); }

    static final class Nova {
        final String json, sha256; final long tamanho;
        Nova(String json) throws IOException {
            try {
                JSONObject o = new JSONObject(json);
                this.json = o.toString(); sha256 = o.getString("sha256"); tamanho = o.getLong("tamanho"); o.getString("versao");
            } catch (JSONException e) { throw new IOException("resposta inesperada"); }
            if (!sha256.matches("[0-9a-f]{64}") || tamanho < 1 || tamanho > MAIOR) throw new IOException("resposta inesperada");
        }
    }

    private Atualizador() { }

    static Nova buscar(String origem) throws IOException {
        HttpURLConnection c = abrir(origem + "versao.json");
        try (InputStream de = c.getInputStream()) {
            ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[4096]; int n;
            while ((n = de.read(b)) > 0) { o.write(b, 0, n); if (o.size() > 65536) throw new IOException("resposta inesperada"); }
            return new Nova(o.toString("UTF-8"));
        } finally { c.disconnect(); }
    }

    /** Deixa o APK em "destino". Se ele já estiver lá, inteiro, não baixa de novo. */
    static void baixar(String origem, Nova v, File destino, Andamento a) throws IOException {
        if (destino.length() == v.tamanho && v.sha256.equals(conferencia(destino))) return;
        File parte = new File(destino.getPath() + ".parte");
        HttpURLConnection c = abrir(origem + "Gibimania.apk");
        try {
            try (InputStream de = c.getInputStream(); OutputStream para = new FileOutputStream(parte)) {
                byte[] b = new byte[65536]; int n, ultimo = -1; long feito = 0;
                while ((n = de.read(b)) > 0) {
                    para.write(b, 0, n); feito += n;
                    if (feito > v.tamanho) break; // publicaram outra no meio: a conferência recusa
                    int pc = (int) (feito * 100 / v.tamanho);
                    if (pc != ultimo) { ultimo = pc; a.em(pc); }
                }
            }
            if (parte.length() != v.tamanho || !v.sha256.equals(conferencia(parte))) throw new IOException("arquivo incompleto");
            destino.delete();
            if (!parte.renameTo(destino)) throw new IOException("sem espaço");
        } finally { c.disconnect(); parte.delete(); }
    }

    private static HttpURLConnection abrir(String u) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(30000); c.setUseCaches(false);
        if (c.getResponseCode() != 200) { int r = c.getResponseCode(); c.disconnect(); throw new IOException("resposta " + r); }
        return c;
    }

    private static String conferencia(File f) throws IOException {
        try (InputStream de = new FileInputStream(f)) {
            MessageDigest m = MessageDigest.getInstance("SHA-256"); byte[] b = new byte[65536]; int n;
            while ((n = de.read(b)) > 0) m.update(b, 0, n);
            StringBuilder s = new StringBuilder();
            for (byte x : m.digest()) s.append(Character.forDigit((x >> 4) & 15, 16)).append(Character.forDigit(x & 15, 16));
            return s.toString();
        } catch (NoSuchAlgorithmException e) { throw new IOException(e); }
    }
}
