using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

// One request at a time over redirected pipes. No capture loop or files.
internal static class RegionCapture
{
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);

    static int Main()
    {
        SetProcessDPIAware();
        using (var input = new BinaryReader(Console.OpenStandardInput()))
        using (var output = Console.OpenStandardOutput())
        {
            try
            {
                while (true)
                {
                    int x = input.ReadInt32(), y = input.ReadInt32();
                    int width = input.ReadInt32(), height = input.ReadInt32();
                    int screenWidth = input.ReadInt32(), screenHeight = input.ReadInt32();
                    if (screenWidth != GetSystemMetrics(0) || screenHeight != GetSystemMetrics(1) ||
                        x < 0 || y < 0 || width < 1 || height < 1 ||
                        width > screenWidth - x || height > screenHeight - y) return 2;

                    using (var bitmap = new Bitmap(width, height, PixelFormat.Format32bppRgb))
                    {
                        var pixels = new byte[checked(width * height * 4)];
                        using (var graphics = Graphics.FromImage(bitmap))
                        {
                            do
                            {
                                if (screenWidth != GetSystemMetrics(0) || screenHeight != GetSystemMetrics(1)) return 2;
                                graphics.CopyFromScreen(x, y, 0, 0, bitmap.Size, CopyPixelOperation.SourceCopy);
                                var data = bitmap.LockBits(new Rectangle(0, 0, width, height),
                                    ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
                                try
                                {
                                    if (data.Stride != width * 4) return 3;
                                    Marshal.Copy(data.Scan0, pixels, 0, pixels.Length);
                                }
                                finally { bitmap.UnlockBits(data); }
                                // The fourth byte in GDI BGRX is unspecified. Emit opaque BGRA.
                                for (int i = 3; i < pixels.Length; i += 4) pixels[i] = 255;
                                output.Write(pixels, 0, pixels.Length);
                                output.Flush();
                            } while (input.ReadByte() == 1);
                        }
                    }
                }
            }
            catch (EndOfStreamException) { return 0; }
            catch (IOException) { return 0; }
            catch (Exception) { return 1; }
        }
    }
}
