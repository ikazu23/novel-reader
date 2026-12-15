using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace IkasumiNovel
{
    /// <summary>アプリの小さな設定（窓の位置・最後に開いたページなど）。prefs.json に保存</summary>
    static class Prefs
    {
        static Dictionary<string, object> data;
        static string PathOf { get { return Path.Combine(App.DataDir, "prefs.json"); } }

        static Dictionary<string, object> Data
        {
            get
            {
                if (data != null) return data;
                try
                {
                    var s = File.ReadAllText(PathOf, Encoding.UTF8);
                    data = new JavaScriptSerializer().DeserializeObject(s) as Dictionary<string, object>;
                }
                catch { }
                if (data == null) data = new Dictionary<string, object>();
                return data;
            }
        }

        public static string Get(string k, string d = null)
        {
            object v;
            return Data.TryGetValue(k, out v) && v != null ? Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture) : d;
        }

        public static void Set(string k, string v)
        {
            Data[k] = v;
            try
            {
                var tmp = PathOf + ".tmp";
                File.WriteAllText(tmp, new JavaScriptSerializer().Serialize(Data), new UTF8Encoding(false));
                if (File.Exists(PathOf)) File.Replace(tmp, PathOf, null, true); else File.Move(tmp, PathOf);
            }
            catch { }
        }

        public static int GetInt(string k, int d)
        {
            int r;
            return int.TryParse(Get(k), out r) ? r : d;
        }
    }
}
