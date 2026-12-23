package br.com.gibiteca;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Acha um Gibimania na mesma rede Wi-Fi, pede vínculo e envia um arquivo. Só Java, sem nada do Android. */
final class Vizinho {
    static final int PORTA = 8765;

    static final class Aparelho {
        final String id, nome, ip; final int porta;
        Aparelho(String id, String ip, int porta, String nome) { this.id = id; this.ip = ip; this.porta = porta; this.nome = nome; }
    }
    static final class Recusa extends IOException {
        final int codigo;
        Recusa(int codigo, String texto) { super(texto); this.codigo = codigo; }
    }
    interface Progresso { void em(long feito, long total); }

    static List<Aparelho> procurar(int porta, int esperaMs) throws IOException {
        List<InetAddress> destinos = new ArrayList<>();
        destinos.add(InetAddress.getByName("255.255.255.255"));
        for (NetworkInterface i : Collections.list(NetworkInterface.getNetworkInterfaces())) {
            if (!i.isUp() || i.isLoopback()) continue;
            for (InterfaceAddress a : i.getInterfaceAddresses()) if (a.getBroadcast() != null) destinos.add(a.getBroadcast());
        }
        return procurar(destinos, porta, esperaMs);
    }

    static List<Aparelho> procurar(List<InetAddress> destinos, int porta, int esperaMs) throws IOException {
        Map<String, Aparelho> achados = new LinkedHashMap<>();
        try (DatagramSocket s = new DatagramSocket()) {
            s.setBroadcast(true);
            byte[] p = "GIBIMANIA?1".getBytes("UTF-8");
            long fim = System.currentTimeMillis() + esperaMs, proximo = 0;
            byte[] b = new byte[512];
            while (System.currentTimeMillis() < fim) {
                if (System.currentTimeMillis() >= proximo) { // repete: pacote pelo ar se perde
                    for (InetAddress d : destinos) try { s.send(new DatagramPacket(p, p.length, d, porta)); } catch (IOException e) { /* essa rede não aceita */ }
                    proximo = System.currentTimeMillis() + 500;
                }
                s.setSoTimeout(200);
                DatagramPacket r = new DatagramPacket(b, b.length);
                try { s.receive(r); } catch (SocketTimeoutException e) { continue; }
                String[] c = new String(r.getData(), 0, r.getLength(), "UTF-8").split("\t", 4);
                if (c.length == 4 && c[0].equals("GIBIMANIA!") && c[2].matches("\\d{1,5}"))
                    achados.put(c[1], new Aparelho(c[1], r.getAddress().getHostAddress(), Integer.parseInt(c[2]), c[3]));
            }
        }
        return new ArrayList<>(achados.values());
    }

    /** Fica esperando a pessoa tocar em "Aceitar" no outro aparelho; devolve a chave do vínculo. */
    static String parear(String ip, int porta, String meuNome) throws IOException {
        HttpURLConnection c = abrir(ip, porta, "/parear?nome=" + enc(meuNome));
        c.setRequestMethod("POST");
        c.setReadTimeout(70000);
        c.setDoOutput(true);
        c.setFixedLengthStreamingMode(0);
        c.getOutputStream().close();
        return resposta(c);
    }

    static void enviar(String ip, int porta, String chave, File arquivo, String nome, Progresso p) throws IOException {
        HttpURLConnection c = abrir(ip, porta, "/enviar?token=" + enc(chave) + "&nome=" + enc(nome));
        c.setRequestMethod("PUT");
        c.setReadTimeout(60000);
        c.setDoOutput(true);
        long total = arquivo.length(), feito = 0;
        c.setFixedLengthStreamingMode(total);
        c.setRequestProperty("Expect", "100-continue"); // vínculo desfeito: descobre antes de mandar tudo
        try (InputStream de = new FileInputStream(arquivo); OutputStream para = c.getOutputStream()) {
            byte[] b = new byte[65536]; int n;
            while ((n = de.read(b)) > 0) { para.write(b, 0, n); feito += n; if (p != null) p.em(feito, total); }
        } catch (IOException e) {
            int cod = -1;
            try { cod = c.getResponseCode(); } catch (IOException x) { /* caiu a conexão */ }
            if (cod > 200) throw new Recusa(cod, "recusado");
            throw e;
        }
        resposta(c);
    }

    private static HttpURLConnection abrir(String ip, int porta, String caminho) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL("http", ip, porta, caminho).openConnection();
        c.setConnectTimeout(6000);
        c.setUseCaches(false);
        return c;
    }
    private static String enc(String s) throws IOException { return URLEncoder.encode(s, "UTF-8").replace("+", "%20"); }
    private static String resposta(HttpURLConnection c) throws IOException {
        int cod = c.getResponseCode();
        InputStream e = cod < 400 ? c.getInputStream() : c.getErrorStream();
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        if (e != null) try (InputStream de = e) { byte[] b = new byte[1024]; int n; while ((n = de.read(b)) > 0 && o.size() < 4096) o.write(b, 0, n); }
        String texto = o.toString("UTF-8").trim();
        if (cod != 200) throw new Recusa(cod, texto);
        return texto;
    }
}
