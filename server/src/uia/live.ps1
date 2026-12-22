# A small window for the desktop tools' test on a real desktop (live.rs): two fields, a tick, a slider and a button.
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object Windows.Forms.Form -Property @{ Text = "UIA test window"; Width = 360; Height = 300 }
$y = 10
foreach ($n in "First", "Second") {
  $t = New-Object Windows.Forms.TextBox -Property @{ AccessibleName = $n; Top = $y; Left = 10; Width = 200 }
  $f.Controls.Add($t); $y += 35
}
$c = New-Object Windows.Forms.CheckBox -Property @{ Text = "Night light"; Top = $y; Left = 10; Width = 200 }
$b = New-Object Windows.Forms.Button -Property @{ Text = "Add"; Top = $y + 35; Left = 10 }
$b.Add_Click({
  $l = New-Object Windows.Forms.Label -Property @{ Text = "Added"; Top = 200; Left = 10 }
  $f.Controls.Add($l); $l.BringToFront()
})
$f.Controls.AddRange(@($c, $b))
$f.Add_Shown({ $f.Activate() })
[void]$f.ShowDialog()
