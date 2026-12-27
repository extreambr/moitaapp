package br.com.gibiteca;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Deixa este aparelho visível na rede Wi-Fi e recebe quadrinhos de outro Gibimania (o outro lado é Vizinho).
 * Mesma conversa do iPad. Nada entra sem a pessoa aceitar o vínculo na tela. Só Java, sem nada do Android.
 */
final class Receptor {
    interface Dono {
        /** Pergunta na tela e espera. Devolve a chave do vínculo, "" se recusou ou null se ninguém respondeu. */
        String pedir(String nome);
        boolean confere(String chave);
        File novoArquivo() throws IOException;
        void andamento(String nome, int porcento); // -1: parou no meio
        void chegou(File arquivo, String nome);
    }

    private final Dono dono;
    private final ServerSocket tcp;
    private final DatagramSocket udp;
    private final byte[] resposta;
    private final AtomicInteger abertas = new AtomicInteger();
    private volatile boolean pedindo;

    Receptor(String id, String nome, int porta, Dono dono) throws IOException {
        this.dono = dono;
        udp = new DatagramSocket(null);
        ServerSocket s = null;
        try {
            udp.setReuseAddress(true);
            udp.bind(new InetSocketAddress(porta));
            s = new ServerSocket();
            s.setReuseAddress(true);
            try { s.bind(new InetSocketAddress(porta)); } catch (IOException e) { s.close(); s = new ServerSocket(0); } // porta ocupada: a resposta diz qual é
        } catch (IOException e) { udp.close(); if (s != null) s.close(); throw e; }
        tcp = s;
        resposta = ("GIBIMANIA!\t" + id + "\t" + tcp.getLocalPort() + "\t" + nome.replaceAll("[\\t\\r\\n]", " ")).getBytes("UTF-8");
        fio(this::responderBuscas);
        fio(this::aceitar);
    }

    /** Some da rede. Um arquivo que já está chegando termina. */
    void desligar() {
        udp.close();
        try { tcp.close(); } catch (IOException e) { /* já fechado */ }
    }

    private static void fio(Runnable r) { Thread t = new Thread(r, "receptor"); t.setDaemon(true); t.start(); }

    private void responderBuscas() {
        byte[] b = new byte[64];
        while (!udp.isClosed()) try {
            DatagramPacket p = new DatagramPacket(b, b.length);
            udp.receive(p);
            if (new String(b, 0, p.getLength(), "UTF-8").startsWith("GIBIMANIA?")) udp.send(new DatagramPacket(resposta, resposta.length, p.getSocketAddress()));
        } catch (IOException e) { if (!udp.isClosed()) pausa(); }
    }

    private void aceitar() {
        while (!tcp.isClosed()) try {
            final Socket s = tcp.accept();
            if (abertas.incrementAndGet() > 6) { abertas.decrementAndGet(); s.close(); continue; }
            fio(() -> { try (Socket c = s) { c.setSoTimeout(30000); atender(c); } catch (IOException | RuntimeException e) { /* o outro lado desistiu */ } finally { abertas.decrementAndGet(); } });
        } catch (IOException e) { if (!tcp.isClosed()) pausa(); }
    }
    private static void pausa() { try { Thread.sleep(200); } catch (InterruptedException e) { /* segue */ } }

    private void atender(Socket s) throws IOException {
        InputStream de = s.getInputStream();
        OutputStream para = s.getOutputStream();
        String[] cab = cabecalho(de);
        String[] pedido = cab[0].split(" ");
        if (pedido.length < 2) { dizer(para, 400, "pedido"); return; }
        long tamanho = -1;
        boolean continua = false;
        for (int k = 1; k < cab.length; k++) {
            int d = cab[k].indexOf(':');
            if (d < 0) continue;
            String nome = cab[k].substring(0, d).trim().toLowerCase(Locale.ROOT), valor = cab[k].substring(d + 1).trim();
            if (nome.equals("content-length") && valor.matches("\\d{1,12}")) tamanho = Long.parseLong(valor);
            else if (nome.equals("expect")) continua = valor.equalsIgnoreCase("100-continue");
        }
        int q = pedido[1].indexOf('?');
        String caminho = q < 0 ? pedido[1] : pedido[1].substring(0, q), consulta = q < 0 ? "" : pedido[1].substring(q + 1);
        if (pedido[0].equals("POST") && caminho.equals("/parear")) parear(para, parametro(consulta, "nome"));
        else if (pedido[0].equals("PUT") && caminho.equals("/enviar")) receber(s, de, para, consulta, tamanho, continua);
        else dizer(para, 404, "nada aqui");
    }

    private void parear(OutputStream para, String nome) throws IOException {
        synchronized (this) {
            if (pedindo) { dizer(para, 409, "ocupado"); return; }
            pedindo = true;
        }
        String chave;
        try { chave = dono.pedir(nome.isEmpty() ? "Um aparelho" : nome.length() > 60 ? nome.substring(0, 60) : nome); }
        finally { pedindo = false; }
        if (chave == null) dizer(para, 408, "sem resposta");
        else if (chave.isEmpty()) dizer(para, 403, "recusado");
        else dizer(para, 200, chave);
    }

    private void receber(Socket s, InputStream de, OutputStream para, String consulta, long tamanho, boolean continua) throws IOException {
        String chave = parametro(consulta, "token"), nome = parametro(consulta, "nome");
        nome = nome.substring(Math.max(nome.lastIndexOf('/'), nome.lastIndexOf('\\')) + 1).replaceAll("\\p{Cntrl}", "").trim();
        if (chave.isEmpty() || !dono.confere(chave)) { recusar(s, para, 403, "sem vínculo"); return; }
        if (!nome.toLowerCase(Locale.ROOT).matches("(?s).+\\.(pdf|cbr|cbz|zip|rar)") || nome.length() > 250) { recusar(s, para, 415, "só PDF, CBR ou CBZ"); return; }
        if (tamanho <= 0) { recusar(s, para, 411, "sem tamanho"); return; }
        File f = dono.novoArquivo();
        if (f.getParentFile().getUsableSpace() < tamanho + (50L << 20)) { recusar(s, para, 507, "falta espaço no aparelho"); return; }
        if (continua) { para.write("HTTP/1.1 100 Continue\r\n\r\n".getBytes("US-ASCII")); para.flush(); }
        boolean ok = false;
        try {
            try (OutputStream o = new FileOutputStream(f)) {
                byte[] b = new byte[65536];
                int ultimo = -1;
                for (long feito = 0; feito < tamanho; ) {
                    int n = de.read(b, 0, (int) Math.min(b.length, tamanho - feito));
                    if (n < 0) throw new IOException("caiu");
                    o.write(b, 0, n);
                    feito += n;
                    int pc = (int) (feito * 100 / tamanho);
                    if (pc != ultimo) { ultimo = pc; dono.andamento(nome, pc); }
                }
            }
            ok = true;
        } finally { if (!ok) { f.delete(); dono.andamento(nome, -1); } }
        dono.chegou(f, nome);
        dizer(para, 200, "ok");
    }

    // responde e escuta um pouco antes de fechar, para o outro lado conseguir ler a resposta
    private static void recusar(Socket s, OutputStream para, int codigo, String texto) throws IOException {
        dizer(para, codigo, texto);
        s.shutdownOutput();
        s.setSoTimeout(500);
        byte[] b = new byte[16384];
        try { for (int k = 0; k < 64 && s.getInputStream().read(b) >= 0; k++) { /* descarta */ } } catch (IOException e) { /* acabou */ }
    }

    private static void dizer(OutputStream para, int codigo, String texto) throws IOException {
        byte[] t = texto.getBytes("UTF-8");
        para.write(("HTTP/1.1 " + codigo + " X\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: " + t.length + "\r\nConnection: close\r\n\r\n").getBytes("US-ASCII"));
        para.write(t);
        para.flush();
    }

    private static String[] cabecalho(InputStream de) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        for (int fim = 0; fim < 4; ) {
            int c = de.read();
            if (c < 0 || o.size() > 8192) throw new IOException("cabeçalho");
            o.write(c);
            fim = c == (fim % 2 == 0 ? '\r' : '\n') ? fim + 1 : c == '\r' ? 1 : 0;
        }
        return o.toString("UTF-8").trim().split("\r\n");
    }

    private static String parametro(String consulta, String nome) throws IOException {
        for (String p : consulta.split("&")) if (p.startsWith(nome + "=")) try { return URLDecoder.decode(p.substring(nome.length() + 1), "UTF-8"); } catch (IllegalArgumentException e) { return ""; }
        return "";
    }
}
