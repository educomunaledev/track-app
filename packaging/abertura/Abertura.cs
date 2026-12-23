// Track.exe: a janela que aparece assim que a pessoa clica.
//
// Por que existe: o programa de verdade (TrackApp.exe) é Python empacotado. Antes da primeira linha
// dele rodar, o Windows carrega a DLL do Python e dezenas de arquivos; no PC da empresa o antivírus
// examina cada um (e, na pasta da rede, ainda tem a cópia). Eram minutos sem NADA na tela.
//
// Este programa é pequeno, usa só o .NET Framework que já vem no Windows e:
//   1. mostra a janela na hora;
//   2. aberto da rede/Downloads: copia o Track para %LOCALAPPDATA%\Track\app\X.Y.Z, com andamento;
//   3. na primeira vez de cada versão, lê todos os arquivos antes de abrir: é aí que o antivírus
//      examina, então dá para mostrar quanto falta (conferido.txt marca que já passou);
//   4. abre o TrackApp.exe e mostra os passos que ele manda (WM_COPYDATA) até a janela abrir.
//
// Clicar de novo enquanto abre só traz esta janela para a frente.
// Compilado em scripts/build_exe.py com o csc do Windows: só C# 5 (sem $"", ?. etc.).
// As regras de qual versão abrir espelham src/track/updater.py (boot).

using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

static class Win
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern uint RegisterWindowMessage(string name);
    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")]
    public static extern bool AllowSetForegroundWindow(int pid);
    [DllImport("user32.dll")]
    public static extern bool ReleaseCapture();
    [DllImport("user32.dll")]
    public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("dwmapi.dll")]
    public static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);

    [StructLayout(LayoutKind.Sequential)]
    public struct CopyData { public IntPtr Kind; public int Size; public IntPtr Data; }
}

/// <summary>O que a janela mostra. O fio de trabalho escreve, a janela lê.</summary>
class Status
{
    readonly object gate = new object();
    string title = "Abrindo o Track", detail = "", step = "";
    double part = -1;
    DateTime since = DateTime.UtcNow;
    public volatile bool Failed;

    public void Set(string t, string d, double p, string s)
    {
        lock (gate)
        {
            if (t != title || p != part) since = DateTime.UtcNow;
            title = t; detail = d ?? ""; part = p; step = s ?? "";
        }
    }

    /// <summary>secs = há quanto tempo nada anda.</summary>
    public void Read(out string t, out string d, out double p, out string s, out double secs)
    {
        lock (gate) { t = title; d = detail; p = part; s = step; secs = (DateTime.UtcNow - since).TotalSeconds; }
    }
}

class Cancelled : Exception { }

/// <summary>Erro já explicado em português para a pessoa.</summary>
class Friendly : Exception
{
    public readonly string Detail;
    public Friendly(string title, string detail) : base(title) { Detail = detail; }
}

static class Program
{
    public const string Core = "TrackApp.exe";
    public const string Title = "Track · iniciando";
    public static readonly DateTime T0 = DateTime.UtcNow;
    public static string Here, Home, AppVersion;
    public static uint AgainMsg;

    [STAThread]
    static void Main(string[] args)
    {
        string me = Assembly.GetExecutingAssembly().Location;
        Here = Path.GetDirectoryName(me);
        string home = Environment.GetEnvironmentVariable("TRACK_HOME");
        Home = string.IsNullOrEmpty(home)
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Track")
            : Path.GetFullPath(home);
        AppVersion = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
        bool hidden = args.Contains("--bandeja");
        bool launched = Environment.GetEnvironmentVariable("TRACK_LAUNCHED") == "1";
        AgainMsg = Win.RegisterWindowMessage("TrackJaEstaAbrindo");
        Log(("clique: " + me + " " + string.Join(" ", args)).Trim());

        bool first;
        using (new Mutex(true, MutexName(), out first))
        {
            // aberto por outro Track (versão nova): a janela anterior ainda está fechando, não é clique repetido
            if (!first && !launched && !hidden && WakeOther())
            {
                Log("já estava abrindo: trouxe a janela para a frente");
                return;
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Status st = new Status();
            Opener op = new Opener(st, args, hidden);
            if (hidden && !launched) op.Run(IntPtr.Zero);
            else Application.Run(new Splash(st, op, hidden));
        }
    }

    static string MutexName()
    {
        using (SHA1 sha = SHA1.Create())
        {
            byte[] b = sha.ComputeHash(Encoding.UTF8.GetBytes(Home.ToLowerInvariant()));
            return "Local\\Track-abrindo-" + BitConverter.ToString(b, 0, 6).Replace("-", "");
        }
    }

    static bool WakeOther()
    {
        int me = Process.GetCurrentProcess().Id;
        for (int i = 0; i < 10; i++)  // a outra pode ter acabado de nascer, ainda sem janela
        {
            foreach (Process p in Process.GetProcessesByName("Track"))
            {
                try
                {
                    if (p.Id == me || p.MainWindowTitle != Title) continue;
                    Win.PostMessage(p.MainWindowHandle, AgainMsg, IntPtr.Zero, IntPtr.Zero);
                    Win.SetForegroundWindow(p.MainWindowHandle);
                    return true;
                }
                catch (InvalidOperationException) { }
                catch (Win32Exception) { }
            }
            Thread.Sleep(150);
        }
        return false;
    }

    public static string LogFile { get { return Path.Combine(Home, "logs", "abertura.log"); } }

    /// <summary>Mesmo arquivo e formato de src/track/early.py (nunca falha).</summary>
    public static void Log(string text)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(LogFile));
            string line = string.Format(CultureInfo.InvariantCulture, "{0:yyyy-MM-dd HH:mm:ss} [{1}] +{2:0.0}s janela: {3}\n",
                DateTime.Now, Process.GetCurrentProcess().Id, (DateTime.UtcNow - T0).TotalSeconds, text);
            byte[] b = new UTF8Encoding(false).GetBytes(line);
            using (FileStream f = new FileStream(LogFile, FileMode.Append, FileAccess.Write, FileShare.ReadWrite))
                f.Write(b, 0, b.Length);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
}

/// <summary>O trabalho: escolher a versão, copiar, conferir e abrir.</summary>
class Opener
{
    static readonly Regex ZipName = new Regex(@"^Track-(\d+\.\d+\.\d+)(?:\s*\(\d+\))?\.zip$", RegexOptions.IgnoreCase);
    static readonly Regex Ver = new Regex(@"^\d+\.\d+\.\d+$");
    const int Block = 1 << 20;
    // só para testar as telas: finge um antivírus/rede lentos (ms por arquivo)
    static readonly int SlowMs = int.Parse("0" + Environment.GetEnvironmentVariable("TRACK_ABERTURA_LENTA"));


    readonly Status st;
    readonly string[] args;
    readonly bool hidden;
    bool firstTime;               // mostra "passo 1 de 3"
    volatile bool cancel;
    Process child;
    readonly object childGate = new object();
    public volatile bool Ready;   // o TrackApp avisou que a janela dele abriu
    public volatile bool GiveWay; // o TrackApp mostrou uma janela (ex.: mensagem de erro): não ficar por cima

    public Opener(Status st, string[] args, bool hidden)
    {
        this.st = st; this.args = args; this.hidden = hidden;
    }

    string AppRoot { get { return Path.Combine(Program.Home, "app"); } }
    static Version V(string s) { return new Version(s); }
    string Step(int n) { return firstTime ? "passo " + n + " de 3" : ""; }
    void Check() { if (cancel) throw new Cancelled(); }

    public void Cancel()
    {
        cancel = true;
        lock (childGate)
        {
            try { if (child != null && !child.HasExited && !Ready) child.Kill(); }
            catch (InvalidOperationException) { }
            catch (Win32Exception) { }
        }
    }

    /// <summary>true = pode fechar a janela; false = ficou um erro na tela.</summary>
    public bool Run(IntPtr splash)
    {
        try
        {
            bool adopted;
            string dir = Choose(out adopted);
            Verify(dir);
            Start(dir, splash, adopted);
            return true;
        }
        catch (Cancelled) { return true; }
        catch (Friendly e)
        {
            Program.Log("erro: " + e.Message + " | " + e.Detail);
            st.Set(e.Message, e.Detail, -1, "");
        }
        catch (Exception e)
        {
            Program.Log("erro: " + e);
            st.Set("O Track não conseguiu abrir", Explain(e), -1, "");
        }
        st.Failed = true;
        return false;
    }

    static int Code(Exception e)
    {
        Win32Exception w = e as Win32Exception;
        return w != null ? w.NativeErrorCode : Marshal.GetHRForException(e) & 0xFFFF;
    }

    static string Explain(Exception e)
    {
        switch (Code(e))
        {
            case 225: case 226: return "O antivírus bloqueou um arquivo do Track. Fale com a TI ou com quem cuida do Track. (TRK-102)";
            case 1260: case 4551: return "O computador tem uma regra que bloqueia este programa. Fale com a TI. (TRK-103)";
            case 112: return "O disco está cheio. Libere espaço e tente de novo. (TRK-104)";
            case 53: case 59: case 64: case 67: case 1231: return "A rede caiu no meio. Confira a rede ou a VPN e tente de novo. (TRK-105)";
            case 5: case 32: return "O Windows negou acesso aos arquivos (geralmente o antivírus ainda está examinando). Espere um pouco e tente de novo. (TRK-106)";
        }
        return e.Message + " (TRK-119)";
    }

    // ---------------------------------------------------------------- qual versão abrir
    string Choose(out bool adopted)
    {
        adopted = false;
        string here = Program.Here;
        bool complete = File.Exists(Path.Combine(here, Program.Core)) && Directory.Exists(Path.Combine(here, "_internal"));
        bool installed = (here + "\\").StartsWith(AppRoot + "\\", StringComparison.OrdinalIgnoreCase);
        if (complete && (installed || Environment.GetEnvironmentVariable("TRACK_NO_LOCAL") == "1")) return here;

        string newest = NewestInstalled();
        if (!complete)
        {
            // só o Track.exe, sem a pasta: aberto de dentro do .zip ou copiado sozinho
            if (newest != null && !installed) return AppDir(newest);
            throw new Friendly("Faltam arquivos do Track",
                "Abra o Track.exe de dentro da pasta Track, com os outros arquivos. Se veio num .zip, clique nele com o botão direito e escolha Extrair Tudo. (TRK-101)");
        }

        adopted = true;
        string mine = Program.AppVersion, zip = null, zipVer = null;
        foreach (string f in SafeZips(Path.Combine(Path.GetDirectoryName(here) ?? here, "versoes")))
        {
            Match m = ZipName.Match(Path.GetFileName(f));
            if (m.Success && (zipVer == null || V(m.Groups[1].Value) > V(zipVer))) { zipVer = m.Groups[1].Value; zip = f; }
        }
        string best = newest != null && V(newest) >= V(mine) ? newest : null;
        bool useZip = zip != null && V(zipVer) >= V(mine) && (best == null || V(zipVer) > V(best));
        if (best != null && !useZip) return AppDir(best);

        firstTime = true;
        if (useZip)
        {
            try { return Install(zipVer, delegate(string tmp) { FromZip(zip, tmp); }); }
            catch (Cancelled) { throw; }
            catch (Friendly) { throw; }
            catch (Exception e)  // .zip ainda sendo copiado, corrompido…: usa esta pasta mesmo
            {
                Program.Log("não deu para instalar pelo .zip " + zipVer + ": " + e.Message);
                if (best != null) return AppDir(best);
            }
        }
        return Install(mine, delegate(string tmp) { FromFolder(here, Path.Combine(tmp, "Track")); });
    }

    string AppDir(string version) { return Path.Combine(AppRoot, version, "Track"); }

    string NewestInstalled()
    {
        string best = null;
        if (!Directory.Exists(AppRoot)) return null;
        foreach (string d in Directory.GetDirectories(AppRoot))
        {
            string n = Path.GetFileName(d);
            if (Ver.IsMatch(n) && File.Exists(Path.Combine(d, "Track", "Track.exe")) && (best == null || V(n) > V(best))) best = n;
        }
        return best;
    }

    static string[] SafeZips(string dir)
    {
        try { return Directory.GetFiles(dir, "*.zip"); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        return new string[0];
    }

    // ---------------------------------------------------------------- copiar para este computador
    string Install(string version, Action<string> fill)
    {
        Directory.CreateDirectory(AppRoot);
        string tmp = Path.Combine(AppRoot, "." + version + "." + Process.GetCurrentProcess().Id + ".tmp");
        try
        {
            Directory.CreateDirectory(tmp);
            Program.Log("instalando a versão " + version);
            fill(tmp);
            Program.Log("cópia pronta");
            ReadAll(Path.Combine(tmp, "Track"));
            Place(tmp, Path.Combine(AppRoot, version));
            Mark(Path.Combine(AppRoot, version));
            return AppDir(version);
        }
        finally { TryDelete(tmp); }
    }

    static void TryDelete(string dir)
    {
        try { if (Directory.Exists(dir)) Directory.Delete(dir, true); }
        catch (IOException) { }  // sobra: updater.cleanup apaga depois
        catch (UnauthorizedAccessException) { }
    }

    void CopyProgress(long done, long total)
    {
        st.Set("Copiando o Track para este computador",
            string.Format("{0:0} de {1:0} MB", done / 1048576.0, total / 1048576.0),
            total > 0 ? Math.Min(1, (double)done / total) : 1, Step(1));
    }

    /// <summary>Copia só o conteúdo: a marca "baixado da internet" não vem junto.</summary>
    void CopyStream(Stream src, string dest, Action<int> moved)
    {
        byte[] buf = new byte[Block];
        using (FileStream o = new FileStream(dest, FileMode.Create, FileAccess.Write, FileShare.None))
        {
            int n;
            while ((n = src.Read(buf, 0, buf.Length)) > 0) { Check(); o.Write(buf, 0, n); moved(n); }
        }
    }

    static FileStream OpenRead(string f)
    {
        return new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
    }

    void Each<T>(IEnumerable<T> items, int threads, Action<T> act)
    {
        try { Parallel.ForEach(items, new ParallelOptions { MaxDegreeOfParallelism = threads }, act); }
        catch (AggregateException e)
        {
            if (cancel) throw new Cancelled();
            Exception one = e.Flatten().InnerExceptions[0];
            Program.Log("erro: " + one);
            throw new Friendly("O Track não conseguiu abrir", Explain(one));
        }
    }

    void FromFolder(string src, string dest)
    {
        st.Set("Copiando o Track para este computador", "Vendo o que precisa ser copiado…", -1, Step(1));
        FileInfo[] files = new DirectoryInfo(src).GetFiles("*", SearchOption.AllDirectories);
        long total = files.Sum(f => f.Length), done = 0;
        Directory.CreateDirectory(dest);
        foreach (string d in files.Select(f => f.DirectoryName).Distinct())
            Directory.CreateDirectory(dest + d.Substring(src.Length));
        Each(files, 6, delegate(FileInfo f)
        {
            Check();
            Thread.Sleep(SlowMs);
            using (FileStream s = OpenRead(f.FullName))
                CopyStream(s, dest + f.FullName.Substring(src.Length),
                    delegate(int n) { CopyProgress(Interlocked.Add(ref done, n), total); });
        });
    }

    void FromZip(string zip, string tmp)
    {
        string local = Path.Combine(tmp, "pacote.zip");  // um arquivo só: bem mais rápido pela rede
        using (FileStream s = OpenRead(zip))
        {
            long total = s.Length, done = 0;
            CopyStream(s, local, delegate(int n) { done += n; CopyProgress(done, total); });
        }
        using (ZipArchive z = ZipFile.OpenRead(local))
        {
            if (z.GetEntry("Track/Track.exe") == null) throw new InvalidDataException("o .zip não é um pacote do Track");
            string root = Path.GetFullPath(tmp) + "\\";
            int i = 0, n = z.Entries.Count;
            foreach (ZipArchiveEntry e in z.Entries)
            {
                Check();
                i++;
                string dest = Path.GetFullPath(Path.Combine(tmp, e.FullName));
                if (!dest.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("caminho proibido no .zip");
                if (e.FullName.EndsWith("/")) { Directory.CreateDirectory(dest); continue; }
                Directory.CreateDirectory(Path.GetDirectoryName(dest));
                using (Stream s = e.Open()) CopyStream(s, dest, delegate(int x) { });
                st.Set("Descompactando o Track", i + " de " + n + " arquivos", (double)i / n, Step(1));
            }
        }
        TryDeleteFile(local);
    }

    static void TryDeleteFile(string f)
    {
        try { File.Delete(f); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    /// <summary>Põe a pasta no lugar. O antivírus pode estar segurando algum arquivo: insiste por ~30 s e,
    /// se não der, copia por cima (mesma saída de updater._place).</summary>
    void Place(string tmp, string target)
    {
        for (int i = 0; i < 12; i++)
        {
            Check();
            if (File.Exists(Path.Combine(target, "Track", "Track.exe"))) return;  // outra abertura terminou antes
            try { Directory.Move(tmp, target); return; }
            catch (IOException e) { Program.Log("mover a pasta negado: " + e.Message); }
            catch (UnauthorizedAccessException e) { Program.Log("mover a pasta negado: " + e.Message); }
            st.Set("Esperando o antivírus liberar os arquivos", "Ele ainda está examinando a cópia nova.", -1, Step(2));
            Thread.Sleep(2500);
        }
        string a = Path.Combine(tmp, "Track"), b = Path.Combine(target, "Track");
        // Track.exe por último: é ele que diz "esta versão está completa"
        foreach (string f in Directory.GetFiles(a, "*", SearchOption.AllDirectories).OrderBy(x => Path.GetFileName(x) == "Track.exe"))
        {
            Check();
            string d = b + f.Substring(a.Length);
            Directory.CreateDirectory(Path.GetDirectoryName(d));
            File.Copy(f, d, true);
        }
    }

    // ---------------------------------------------------------------- antivírus
    static string MarkFile(string versionDir) { return Path.Combine(versionDir, "conferido.txt"); }

    static void Mark(string versionDir)
    {
        try { File.WriteAllText(MarkFile(versionDir), "O Track já leu todos os arquivos desta versão uma vez.\r\n"); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    /// <summary>Versão instalada por outro caminho (atualização) e ainda não lida.</summary>
    void Verify(string dir)
    {
        string versionDir = Path.GetDirectoryName(dir);
        if (!(dir + "\\").StartsWith(AppRoot + "\\", StringComparison.OrdinalIgnoreCase) || File.Exists(MarkFile(versionDir))) return;
        firstTime = true;
        ReadAll(dir);
        Mark(versionDir);
    }

    /// <summary>Lê cada arquivo. O antivírus examina na leitura e guarda o resultado: depois disso o
    /// programa carrega rápido, e aqui dá para contar quantos faltam.</summary>
    void ReadAll(string dir)
    {
        string[] files = Directory.GetFiles(dir, "*", SearchOption.AllDirectories);
        int done = 0, refused = 0;
        string sample = null;
        DateTime t = DateTime.UtcNow;
        Each(files, 4, delegate(string f)
        {
            Check();
            Thread.Sleep(SlowMs);
            try
            {
                byte[] buf = new byte[1 << 16];
                using (FileStream s = OpenRead(f))
                    while (s.Read(buf, 0, buf.Length) > 0) Check();
            }
            catch (IOException e)
            {
                if (Code(e) == 225 || Code(e) == 226 || e is FileNotFoundException) { Interlocked.Increment(ref refused); sample = f; }
            }
            catch (UnauthorizedAccessException) { Interlocked.Increment(ref refused); sample = f; }
            int d = Interlocked.Increment(ref done);
            st.Set("O antivírus está conferindo os arquivos", d + " de " + files.Length + " arquivos", (double)d / files.Length, Step(2));
        });
        Program.Log(string.Format(CultureInfo.InvariantCulture, "{0} arquivos lidos em {1:0.0}s, {2} recusados{3}",
            files.Length, (DateTime.UtcNow - t).TotalSeconds, refused, sample == null ? "" : " (ex.: " + Path.GetFileName(sample) + ")"));
        if (refused > 0)
            throw new Friendly("O antivírus bloqueou arquivos do Track",
                refused + (refused == 1 ? " arquivo" : " arquivos") + " (ex.: " + Path.GetFileName(sample) + "). Fale com a TI ou com quem cuida do Track. (TRK-102)");
    }

    // ---------------------------------------------------------------- abrir
    static string Quote(string a) { return a.IndexOf(' ') >= 0 ? "\"" + a + "\"" : a; }

    void Start(string dir, IntPtr splash, bool adopted)
    {
        Check();
        st.Set("Abrindo o Track", "Carregando o programa…", -1, Step(3));
        string exe = Path.Combine(dir, Program.Core);
        bool old = !File.Exists(exe);  // versão anterior a esta janela: o Track.exe dela já é o programa
        if (old) exe = Path.Combine(dir, "Track.exe");
        ProcessStartInfo si = new ProcessStartInfo(exe, string.Join(" ", args.Select(Quote)));
        si.UseShellExecute = false;
        si.WorkingDirectory = dir;
        // resto do Track que abriu esta janela (PyInstaller) não pode vazar para o novo
        foreach (string k in si.EnvironmentVariables.Keys.Cast<string>().ToArray())
            if (k.StartsWith("_PYI", StringComparison.OrdinalIgnoreCase) || k.StartsWith("_MEI", StringComparison.OrdinalIgnoreCase))
                si.EnvironmentVariables.Remove(k);
        if (splash != IntPtr.Zero) si.EnvironmentVariables["TRACK_SPLASH_HWND"] = splash.ToInt64().ToString();
        if (adopted)
        {
            si.EnvironmentVariables["TRACK_LAUNCHED"] = "1";           // a versão já foi escolhida aqui
            si.EnvironmentVariables["TRACK_ORIGIN"] = Program.Here;    // para achar a pasta `versoes`
        }
        Process p;
        lock (childGate)
        {
            Check();
            p = child = Process.Start(si);
        }
        Program.Log("abriu " + exe + " [" + p.Id + "]");
        Win.AllowSetForegroundWindow(p.Id);
        if (splash == IntPtr.Zero) return;
        if (old || hidden)
        {
            p.WaitForExit(5000);  // tempo do Track anterior ver que esta versão está viva
            return;
        }
        while (!Ready && !p.WaitForExit(100))
        {
            Check();
            if (GiveWay) continue;
            p.Refresh();
            if (p.MainWindowHandle == IntPtr.Zero) continue;
            GiveWay = true;
            Win.SetForegroundWindow(p.MainWindowHandle);
        }
        Check();
        if (!Ready && p.ExitCode != 0)
            throw new Friendly("O Track fechou antes de abrir",
                "Tente de novo. Se repetir, clique em Ver registro e mande o arquivo para quem cuida do Track (TRK-107, saída " + p.ExitCode + ").");
    }
}

/// <summary>A janela. Tudo desenhado aqui, sem imagens.</summary>
class Splash : Form
{
    static readonly Color Bg = ColorTranslator.FromHtml("#0f1016"), Line = ColorTranslator.FromHtml("#3a3f58"),
        Ink = ColorTranslator.FromHtml("#e9ebf5"), Accent = ColorTranslator.FromHtml("#7c8cff"),
        Soft = ColorTranslator.FromHtml("#a3aac4"), Warn = ColorTranslator.FromHtml("#ff9f43");
    const int WmCopyData = 0x4A;
    const TextFormatFlags One = TextFormatFlags.NoPadding | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix;
    const TextFormatFlags Wrap = TextFormatFlags.NoPadding | TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix;
    const TextFormatFlags Mid = TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter;

    readonly Status st;
    readonly Opener op;
    readonly bool ghost;
    readonly float k;
    readonly Font fBrand, fTitle, fText, fSmall;
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
    DateTime again = DateTime.MinValue;
    Rectangle xBox, retryBox, logBox;

    public Splash(Status st, Opener op, bool ghost)
    {
        this.st = st; this.op = op; this.ghost = ghost;
        using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) k = g.DpiX / 96f;
        AutoScaleMode = AutoScaleMode.None;
        Text = ghost ? "Track" : Program.Title;
        FormBorderStyle = FormBorderStyle.None;
        DoubleBuffered = true;
        BackColor = Bg;
        fBrand = Px(30, FontStyle.Bold); fTitle = Px(17, FontStyle.Bold); fText = Px(13, FontStyle.Regular); fSmall = Px(12, FontStyle.Regular);
        if (ghost)
        {
            // abrir escondido (--bandeja) depois de atualizar: o Track anterior procura uma janela "Track…"
            // para saber que esta versão está viva. Fica fora da tela.
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            Bounds = new Rectangle(-32000, -32000, 1, 1);
        }
        else
        {
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(S(480), S(220));
            TopMost = true;
            try { Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); }
            catch (ArgumentException) { }  // caminho de rede (\\servidor): sem ícone na barra
            xBox = new Rectangle(ClientSize.Width - S(40), 0, S(40), S(38));
            retryBox = new Rectangle(S(30), S(206), S(130), S(32));
            logBox = new Rectangle(S(170), S(206), S(110), S(32));
            AccessibleName = "Abrindo o Track";
        }
        timer.Interval = 60;
        timer.Tick += delegate
        {
            if (op.GiveWay && TopMost) TopMost = false;
            int tall = S(st.Failed ? 256 : 220);  // com erro, cabe o recado e os botões
            if (ClientSize.Height != tall) ClientSize = new Size(ClientSize.Width, tall);
            Invalidate();
        };
    }

    int S(int v) { return (int)Math.Round(v * k); }
    Font Px(int size, FontStyle s) { return new Font("Segoe UI", size * k, s, GraphicsUnit.Pixel); }
    protected override bool ShowWithoutActivation { get { return ghost; } }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        if (!ghost)
        {
            int round = 2;
            try { Win.DwmSetWindowAttribute(Handle, 33, ref round, 4); }  // cantos do Windows 11
            catch (DllNotFoundException) { }
            Activate();
            Refresh();
            timer.Start();
        }
        Program.Log("na tela");
        Go();
    }

    void Go()
    {
        IntPtr h = Handle;
        Thread t = new Thread(delegate()
        {
            bool ok = op.Run(h);
            if (ok || ghost)
                try { BeginInvoke((Action)Close); }
                catch (InvalidOperationException) { }
        });
        t.IsBackground = true;
        t.Start();
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WmCopyData)
        {
            Win.CopyData c = (Win.CopyData)Marshal.PtrToStructure(m.LParam, typeof(Win.CopyData));
            if (c.Kind.ToInt64() == 0x54524B && c.Size >= 2 && c.Size < 8192)
            {
                FromCore(Marshal.PtrToStringUni(c.Data, c.Size / 2));
                m.Result = (IntPtr)1;
                return;
            }
        }
        else if (Program.AgainMsg != 0 && m.Msg == Program.AgainMsg)
        {
            again = DateTime.UtcNow;
            Activate();
        }
        base.WndProc(ref m);
    }

    /// <summary>Passos que o TrackApp manda (early.py): "texto\ndetalhe"; "\x01" = a janela dele abriu.</summary>
    void FromCore(string s)
    {
        if (s == "\x01")
        {
            op.Ready = true;
            Hide();
            return;
        }
        string[] p = s.Split(new[] { '\n' }, 2);
        Match m = Regex.Match(p[0], @"\s*(\d{1,3})%$");
        double part = m.Success ? Math.Min(100, int.Parse(m.Groups[1].Value)) / 100.0 : -1;
        string extra = p.Length > 1 ? p[1] : "", step, t, d; double x, y;
        st.Read(out t, out d, out x, out step, out y);
        string text = m.Success ? p[0].Substring(0, m.Index) : p[0];
        st.Set("Abrindo o Track", extra.Length > 0 ? text + " (" + extra + ")" : text, part, step);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        if (ghost) return;
        string title, detail, step; double part, secs;
        st.Read(out title, out detail, out part, out step, out secs);
        double total = (DateTime.UtcNow - Program.T0).TotalSeconds;
        bool bad = st.Failed, twice = (DateTime.UtcNow - again).TotalSeconds < 6;
        Graphics g = e.Graphics;
        int w = ClientSize.Width, h = ClientSize.Height, pad = S(30);
        using (Brush b = new SolidBrush(bad ? Warn : Accent)) g.FillRectangle(b, 0, 0, S(5), h);
        int bw = TextRenderer.MeasureText(g, "track", fBrand, Size.Empty, One).Width;
        TextRenderer.DrawText(g, "track", fBrand, new Point(pad, S(16)), Ink, One);
        TextRenderer.DrawText(g, ".", fBrand, new Point(pad + bw, S(16)), Accent, One);
        TextRenderer.DrawText(g, "✕", fText, xBox, Soft, Mid);
        TextRenderer.DrawText(g, title, fTitle, new Rectangle(pad, S(66), w - 2 * pad, S(26)), Ink, One | TextFormatFlags.EndEllipsis);
        if (bad)
        {
            TextRenderer.DrawText(g, detail, fText, new Rectangle(pad, S(96), w - 2 * pad, S(68)), Soft, Wrap);
            TextRenderer.DrawText(g, "Entre em contato com o responsável pelo Track da sua área.", fText, new Rectangle(pad, S(172), w - 2 * pad, S(20)), Ink, One);
            Puppy(g, w - S(118), S(4), 60 * k / 100f);
            Button(g, retryBox, "Tentar de novo", true);
            Button(g, logBox, "Ver registro", false);
            return;
        }
        TextRenderer.DrawText(g, detail, fText, new Rectangle(pad, S(94), w - 2 * pad, S(20)), Soft, One | TextFormatFlags.EndEllipsis);

        Rectangle bar = new Rectangle(pad, S(122), w - 2 * pad, S(6));
        using (Brush b = new SolidBrush(Line)) g.FillRectangle(b, bar);
        using (Brush b = new SolidBrush(Accent))
        {
            if (part >= 0) g.FillRectangle(b, bar.X, bar.Y, (int)(bar.Width * part), bar.Height);
            else
            {
                int len = bar.Width / 4;
                int x = (int)(((total * 0.6) % 1.0) * (bar.Width + len)) - len;
                g.FillRectangle(b, Rectangle.Intersect(bar, new Rectangle(bar.X + x, bar.Y, len, bar.Height)));
            }
        }

        string hint = ""; Color hc = Soft;
        if (twice) { hint = "O Track já está abrindo. É só esperar, não precisa clicar de novo."; hc = Warn; }
        else if (secs > 120) { hint = "Está parado há bastante tempo. Feche no ✕ e tente de novo. Se repetir, avise quem cuida do Track."; hc = Warn; }
        else if (secs > 8) hint = "Está demorando mais que o normal. Costuma ser o antivírus examinando o programa. Pode esperar, não precisa clicar de novo.";
        else if (step.Length > 0) hint = "A primeira vez pode levar alguns minutos. Depois abre rápido.";
        TextRenderer.DrawText(g, hint, fSmall, new Rectangle(pad, S(138), w - 2 * pad, S(38)), hc, Wrap);

        string foot = "versão " + Program.AppVersion + (step.Length > 0 ? " · " + step : "");
        if (total >= 3) foot += " · " + (total < 60 ? (int)total + " s" : (int)(total / 60) + " min " + ((int)total % 60) + " s");
        TextRenderer.DrawText(g, foot, fSmall, new Rectangle(pad, S(190), w - 2 * pad, S(20)), Soft, One);
    }

    /// <summary>Cachorrinho triste, desenhado aqui mesmo (quadro de 100 x 100).</summary>
    static void Puppy(Graphics g, float x, float y, float s)
    {
        System.Drawing.Drawing2D.GraphicsState was = g.Save();
        g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        g.TranslateTransform(x, y);
        g.ScaleTransform(s, s);
        using (Brush fur = new SolidBrush(ColorTranslator.FromHtml("#e9b979")), ear = new SolidBrush(ColorTranslator.FromHtml("#a86f3d")),
            snout = new SolidBrush(ColorTranslator.FromHtml("#fff3e0")), dark = new SolidBrush(ColorTranslator.FromHtml("#2b2230")),
            tear = new SolidBrush(ColorTranslator.FromHtml("#7cc4ff")))
        using (Pen line = new Pen(ColorTranslator.FromHtml("#2b2230"), 3f))
        {
            line.StartCap = line.EndCap = System.Drawing.Drawing2D.LineCap.Round;
            g.FillEllipse(fur, 16, 14, 68, 70);
            g.FillEllipse(ear, 4, 22, 24, 50);
            g.FillEllipse(ear, 72, 22, 24, 50);
            g.FillEllipse(snout, 32, 48, 36, 32);
            g.FillEllipse(dark, 31, 40, 11, 13);
            g.FillEllipse(dark, 58, 40, 11, 13);
            g.FillEllipse(Brushes.White, 33, 42, 4, 4);
            g.FillEllipse(Brushes.White, 60, 42, 4, 4);
            g.DrawLine(line, 28, 36, 39, 31);
            g.DrawLine(line, 72, 36, 61, 31);
            g.FillEllipse(dark, 43, 52, 14, 10);
            g.DrawArc(line, 42, 68, 16, 10, 200, 140);
            g.FillEllipse(tear, 64, 56, 7, 10);
        }
        g.Restore(was);
    }

    void Button(Graphics g, Rectangle r, string text, bool main)
    {
        using (Brush b = new SolidBrush(main ? Accent : Line)) g.FillRectangle(b, r);
        TextRenderer.DrawText(g, text, fText, r, main ? Bg : Ink, Mid);
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        bool hot = xBox.Contains(e.Location) || (st.Failed && (retryBox.Contains(e.Location) || logBox.Contains(e.Location)));
        Cursor = hot ? Cursors.Hand : Cursors.Default;
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        if (e.Button != MouseButtons.Left) return;
        if (xBox.Contains(e.Location)) Close();
        else if (st.Failed && retryBox.Contains(e.Location)) Retry();
        else if (st.Failed && logBox.Contains(e.Location)) ShowLog();
        else
        {
            Win.ReleaseCapture();
            Win.SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero);  // arrastar por qualquer lugar
        }
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        if (e.KeyCode == Keys.Escape && st.Failed) Close();
        else if (e.KeyCode == Keys.Enter && st.Failed) Retry();
    }

    void Retry()
    {
        st.Failed = false;
        st.Set("Abrindo o Track", "Tentando de novo…", -1, "");
        Go();
    }

    void ShowLog()
    {
        try { Process.Start("explorer.exe", "/select,\"" + Program.LogFile + "\""); }
        catch (Win32Exception) { }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!op.Ready && !ghost) op.Cancel();  // fechou no X: não deixa o programa abrindo por trás
        base.OnFormClosing(e);
    }
}
