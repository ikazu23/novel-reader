# iPhone版：Capacitor が作った Xcode プロジェクトに、Swift のファイルとスクリプト（kz フォルダ）を足す
require 'xcodeproj'
path = ARGV[0] || 'mobile-app/ios/App/App.xcodeproj'
proj = Xcodeproj::Project.open(path)
target = proj.targets.find { |t| t.name == 'App' } or abort('App target not found')
group = proj.main_group.children.find { |g| g.respond_to?(:path) && (g.path == 'App' || g.name == 'App') } or abort('App group not found')
Dir[File.join(File.dirname(path), 'App', 'Kz*.swift')].sort.each do |f|
  name = File.basename(f)
  next if group.files.any? { |r| r.path == name }
  ref = group.new_reference(name)
  target.source_build_phase.add_file_reference(ref, true)
  puts "added #{name}"
end
unless group.children.any? { |r| r.respond_to?(:path) && r.path == 'kz' }
  ref = group.new_reference('kz')
  ref.last_known_file_type = 'folder'
  target.resources_build_phase.add_file_reference(ref, true)
  puts 'added kz folder'
end
target.build_configurations.each do |c|
  c.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '15.0'
  c.build_settings['TARGETED_DEVICE_FAMILY'] = '1,2'
end
proj.save
